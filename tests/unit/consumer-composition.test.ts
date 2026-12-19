import { expect, expectTypeOf, test } from "bun:test";
import { Option, Result } from "../../src/index.ts";

type ErrorOf<R> = R extends Result<infer _T, infer E> ? E : never;

type Store = { readonly id: string };
type Product = { readonly name: string };
type LookupError = { readonly code: "store-read-failed" };
type MenuError = { readonly code: "menu-read-failed" };
type MissingStore = { readonly code: "store-not-found"; readonly id: string };

function requireStore(
  found: Result<Option<Store>, LookupError>,
  id: string,
): Result<Store, LookupError | MissingStore> {
  return found.whenNone(() => ({ code: "store-not-found", id }));
}

function getMenu(
  found: Result<Option<Store>, LookupError>,
  id: string,
  list: (store: Store) => Promise<Result<readonly Product[], MenuError>>,
) {
  return requireStore(found, id).andThenAsync(async (store) =>
    (await list(store)).map((products) => ({ store, products })),
  );
}

test("Delivery menu keeps lookup failure, absence and menu failure distinct", async () => {
  const id = "store-1";
  const store = { id };
  const lookupError = { code: "store-read-failed" } as const;
  const menuError = { code: "menu-read-failed" } as const;
  const products = [{ name: "Lunch" }];
  let reads = 0;
  const failedMenu = async () => {
    reads++;
    return Result.Fail(menuError);
  };
  const unavailable = await getMenu(Result.Fail(lookupError), id, failedMenu);
  expect(unavailable.plain().error).toBe(lookupError);
  const missing = await getMenu(Result.Ok(Option.None()), id, failedMenu);
  expect(missing.plain()).toEqual({
    success: false,
    error: { code: "store-not-found", id },
  });
  expect(reads).toBe(0);
  const found = Result.Ok(Option.Some(store));
  const failed = await getMenu(found, id, failedMenu);
  expect(failed.plain().error).toBe(menuError);
  expect(reads).toBe(1);
  const loaded = await getMenu(found, id, async () => Result.Ok(products));
  expect(loaded.plain()).toEqual({ success: true, value: { store, products } });
  expectTypeOf(loaded).toEqualTypeOf<
    Result<
      { store: Store; products: readonly Product[] },
      LookupError | MissingStore | MenuError
    >
  >();
});

type Answer = { readonly player: { readonly id: string } | null };

test("Games registration extracts the ID without wrapping an extra Result", () => {
  const id = (answer: Result<Answer, "offline">) =>
    answer.andThen(({ player }) =>
      Option.Of(player)
        .map((value) => value.id)
        .asResultValue("unavailable" as const),
    );
  const registered = id(Result.Ok({ player: { id: "player-1" } }));
  expectTypeOf(registered).toEqualTypeOf<
    Result<string, "offline" | "unavailable">
  >();
  expect(registered.unwrap()).toBe("player-1");
  expect(id(Result.Ok({ player: null })).plain().error).toBe("unavailable");
  expect(id(Result.Fail("offline")).plain().error).toBe("offline");
});

function flatMapOption<
  T extends NonNullable<unknown>,
  U extends NonNullable<unknown>,
>(current: Option<T>, next: (value: NoInfer<T>) => Option<U>): Option<U> {
  return current.match({ some: next, none: () => Option.None<U>() });
}

test("Games Option projection can preserve absence without nesting", () => {
  type Source = { readonly id: string; readonly label: Option<string> };
  const labelFor = (entry: Option<Source>) =>
    flatMapOption(entry, ({ id, label }) =>
      label.filter((value) => value.length > 0).map((value) => ({ id, value })),
    );
  const found = labelFor(Option.Some({ id: "1", label: Option.Some("label") }));
  expectTypeOf(found).toEqualTypeOf<Option<{ id: string; value: string }>>();
  expect(found.unwrap()).toEqual({ id: "1", value: "label" });
  expect(
    labelFor(Option.Some({ id: "1", label: Option.Some("") })).get(),
  ).toBeNull();
  expect(labelFor(Option.None()).get()).toBeNull();
});

function readConfig(
  read: () => string | null | Promise<string | null>,
  parse: (value: unknown) => number | null,
) {
  const source = Result.Try(
    read,
    (cause) => ({ code: "unreadable", cause }) as const,
  );
  return source.then((result) =>
    result
      .map((text) => Option.Of(text))
      .whenNone(() => ({ code: "missing" }) as const)
      .andThenAsync(async (text) => {
        const json = await Result.Try(
          (): unknown => JSON.parse(text),
          (cause) => ({ code: "invalid-json", cause }) as const,
        );
        return json.andThenAsync(async (data) =>
          (
            await Result.Try(
              () => Option.Of(parse(data)),
              (cause) => ({ code: "invalid-config", cause }) as const,
            )
          ).whenNone(() => ({ code: "invalid-config" }) as const),
        );
      }),
  );
}

test("Physics config capture covers read, decoding and validation independently", async () => {
  const parse = (value: unknown) => (typeof value === "number" ? value : null);
  expect((await readConfig(() => "0", parse)).unwrap()).toBe(0);
  expect((await readConfig(() => null, parse)).plain().error).toEqual({
    code: "missing",
  });
  expect((await readConfig(() => "{", parse)).plain().error?.code).toBe(
    "invalid-json",
  );
  expect((await readConfig(() => "{}", parse)).plain().error).toEqual({
    code: "invalid-config",
  });
  const cause = new Error("validator failed");
  expect(
    (
      await readConfig(
        () => "{}",
        () => {
          throw cause;
        },
      )
    ).plain().error,
  ).toEqual({ code: "invalid-config", cause });
  expect(
    (await readConfig(() => Promise.reject(cause), parse)).plain().error,
  ).toEqual({ code: "unreadable", cause });
});

test("Composition preserves union branches and does not capture callback throws", async () => {
  const source = Result.Ok<number, "source">(1);
  const step = (value: number) =>
    value > 0 ? Result.Ok(value.toString()) : Result.Ok(value);
  expectTypeOf(source.andThen(step)).toEqualTypeOf<
    Result<string | number, "source">
  >();
  expectTypeOf(
    await source.andThenAsync(async (value) => step(value)),
  ).toEqualTypeOf<Result<string | number, "source">>();
  const validate = (value: number) =>
    value === 0
      ? Result.Fail("zero" as const)
      : value < 0
        ? Result.Fail("negative" as const)
        : Result.Ok(value);
  expectTypeOf(source.andThen(validate)).toEqualTypeOf<
    Result<number, "source" | "zero" | "negative">
  >();

  const rejected = new Error("step rejected");
  await expect(
    source.andThenAsync(() => Promise.reject(rejected)),
  ).rejects.toBe(rejected);
  await expect(
    source.andThenAsync(() => {
      throw rejected;
    }),
  ).rejects.toBe(rejected);
  expect(() =>
    source.andThen(() => {
      throw rejected;
    }),
  ).toThrow(rejected);
});

test("Composition returns the next Result directly and skips a failed receiver", async () => {
  const error = new Error("upstream");
  const failed = Result.Fail<Error, number>(error);
  const skipped = () => {
    throw new Error("Unexpected callback invocation");
  };
  expect(failed.andThen(skipped).plain().error).toBe(error);
  expect((await failed.andThenAsync(skipped)).plain().error).toBe(error);

  const next = Result.Ok("next");
  const promise = Promise.resolve(next);
  const thenable: PromiseLike<typeof next> = {
    then: promise.then.bind(promise),
  };
  expect(Result.Ok(1).andThen(() => next)).toBe(next);
  expect(await Result.Ok(1).andThenAsync(() => next)).toBe(next);
  expect(await Result.Ok(1).andThenAsync(() => thenable)).toBe(next);
});

export function rejectedConsumerExamples(
  source: Result<number, "source">,
  registrations: Result<string, "offline" | "unavailable">,
): void {
  // @ts-expect-error The diagnostic should point at the step with the incompatible payload.
  source.andThen((value: Store) => Result.Ok(value.id));
  // @ts-expect-error Async steps belong to andThenAsync.
  source.andThen(async (value) => Result.Ok(value));
  // @ts-expect-error A promised raw value must be mapped or explicitly wrapped as a Result.
  void source.andThenAsync(async (value) => value.toString());
  // @ts-expect-error Exhaustive feedback must include the unavailable error.
  const labels = { offline: "Try again when online" } satisfies Record<
    ErrorOf<typeof registrations>,
    string
  >;
  void labels;
  // @ts-expect-error An explicit public return contract catches Result nested by map.
  const nested: Result<string, "source"> = source.map((value) =>
    Result.Ok(value.toString()),
  );
  void nested;
}
