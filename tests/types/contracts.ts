import { expectTypeOf } from "bun:test";
import { Option, Result } from "../../src/index.ts";
import type {
  FlattenedOption,
  NestedOption,
  ResultPlain,
} from "../../src/index.ts";

type RecursiveLeft = Option<"left" | RecursiveRight>;
type RecursiveRight = Option<"right" | RecursiveLeft>;

export function checkCallbackBoundaries(
  option: Option<number>,
  result: Result<number, number>,
  maybeThen: () => { then?: PromiseLike<number>["then"] },
  conditionalThen: () => { then: string | PromiseLike<number>["then"] },
  mixedThenMethods: () => {
    then:
      | ((fulfill: (value: number) => void) => void)
      | ((fulfill: string) => void);
  },
): void {
  const formatter = {
    prefix: "id:",
    label(this: { prefix: string }, value: number) {
      return this.prefix + value;
    },
    error(this: { prefix: string }) {
      return new Error(this.prefix);
    },
    predicate(this: { prefix: string }, value: number) {
      return value > this.prefix.length;
    },
  };

  // @ts-expect-error Map invokes its projection without a receiver.
  option.map(formatter.label);
  // @ts-expect-error The functional Map also invokes its projection without a receiver.
  Result.Map(formatter.label);
  // @ts-expect-error Filter invokes its predicate without a receiver.
  option.filter(formatter.predicate);
  // @ts-expect-error Observers do not bind the original object.
  result.ifFailure(formatter.label);
  // @ts-expect-error Error factories are invoked without a receiver.
  option.asResult(formatter.error);
  // @ts-expect-error An optional callable then can still be present at runtime.
  option.ifSome(maybeThen);
  // @ts-expect-error A then property with function and data alternatives can be awaitable.
  result.ifSuccess(conditionalThen);
  // @ts-expect-error Pipe invokes its stages as standalone functions. Use Option.Unwrap.
  option.pipe(option.unwrap);
  // @ts-expect-error Pipe invokes its stages as standalone functions. Use Result.Plain.
  result.pipe(result.plain);
  const { get } = option;
  // @ts-expect-error A detached instance getter cannot read its Option.
  get();
  expectTypeOf(option.pipe(Option.Unwrap)).toEqualTypeOf<number>();
  expectTypeOf(result.pipe(Result.Plain)).toEqualTypeOf<
    ResultPlain<number, number>
  >();

  const compute = () => 1;
  const asyncMapper = async () => "offline";
  // @ts-expect-error Try's synchronous error mapper must return the error value directly.
  void Result.Try(compute, asyncMapper);
  // @ts-expect-error Returning a promise from only some mapper branches is still unsafe.
  void Result.Promise(Promise.resolve(1), (error) =>
    typeof error === "string" ? error : Promise.resolve("offline"),
  );
  // @ts-expect-error Explicit generic arguments must not bypass the mapper check.
  void Result.Try<number, Promise<string>>(compute, asyncMapper);
  // @ts-expect-error An optional then can change the value at runtime without changing Awaited<T>.
  void Result.Try(maybeThen);
  // @ts-expect-error A property that is only sometimes callable makes the awaited type ambiguous.
  void Result.Try(conditionalThen);
  // @ts-expect-error Every possible then method must accept the fulfillment callback.
  void Result.Try(mixedThenMethods);
  const malformedThen = () => ({ then: (_resolve: string) => {} });
  // @ts-expect-error Await would call then with a fulfillment callback, not a string.
  void Result.Try(malformedThen);
  const missingResolver = () => ({ then: () => {} });
  // @ts-expect-error Await would get stuck waiting for a callback this thenable does not accept.
  void Result.Try(missingResolver);
  expectTypeOf(Result.Try(() => Promise.reject("offline"))).toEqualTypeOf<
    Promise<Result<never, unknown>>
  >();
  expectTypeOf(option.map(formatter.label.bind(formatter))).toEqualTypeOf<
    Option<string>
  >();
  expectTypeOf(
    result.match({
      success(value) {
        return String(this.failure(value));
      },
      failure: (error) => String(error),
    }),
  ).toEqualTypeOf<string>();
  expectTypeOf(
    Result.Try(
      () => 1,
      () => ({ then: "metadata" }),
    ),
  ).toEqualTypeOf<Promise<Result<number, { then: string }>>>();
}

export function checkPipeContracts(
  option: Option<number>,
  result: Result<number, "input">,
): void {
  const increment = Option.Map((value: number) => value + 1);
  const text = Option.Map((value: number) => String(value));
  const required = (value: Option<string>) =>
    value.asResultValue("missing" as const);
  const block = [increment, increment, increment, increment] as const;
  const long = [...block, ...block, ...block, ...block] as const;

  expectTypeOf(option.pipe()).toEqualTypeOf<Option<number>>();
  expectTypeOf(option.pipe((value) => value.get())).toEqualTypeOf<
    number | null | undefined
  >();
  expectTypeOf(option.pipe(...long, text, required)).toEqualTypeOf<
    Result<string, "missing">
  >();
  expectTypeOf(result.pipe()).toEqualTypeOf<Result<number, "input">>();
  const keepInputError = (value: Result<number, "input">) => value.map(String);
  const expose = (value: Result<string, "input">) => value.plain();
  expectTypeOf(result.pipe(keepInputError, expose)).toEqualTypeOf<
    ResultPlain<string, "input">
  >();
  const read = (value: Option<number>) => value.orElse(0);
  const toUnion = (value: number): number | string => value || "empty";
  const toString = (value: number | string) => String(value);
  const needsString = (value: string) => value.length;
  expectTypeOf(option.pipe(read, toUnion, toString)).toEqualTypeOf<string>();
  // @ts-expect-error The next function must accept every member of the union.
  option.pipe(read, toUnion, needsString);
  // @ts-expect-error The 18th stage needs numbers, while the 17th produces strings.
  option.pipe(...long, text, increment, required);
  // @ts-expect-error The first stage receives the full Option.
  option.pipe(needsString);
  const sameType: ((value: Option<number>) => Option<number>)[] = [increment];
  expectTypeOf(option.pipe(...sameType)).toEqualTypeOf<Option<number>>();
  const unknownOrder = [increment, text];
  // @ts-expect-error Only ordered tuples can establish compatibility between different types.
  option.pipe(...unknownOrder);

  function needsReceiver(this: { prefix: string }, value: Option<number>) {
    return this.prefix + String(value.get());
  }
  // @ts-expect-error Pipe invokes a stage without binding a receiver.
  option.pipe(needsReceiver);
}

export function checkAuditedContracts(
  fields:
    | { name: Result<string, "invalid-name"> }
    | { age: Result<number, "invalid-age"> },
  sharedFields:
    | { id: Result<number, "invalid-id">; name: Result<string, "invalid-name"> }
    | { id: Result<number, "invalid-id">; age: Result<number, "invalid-age"> },
  nested: NestedOption<number>,
  option: Option<string | number>,
): void {
  expectTypeOf(Result.Zip(fields)).toEqualTypeOf<
    Result<{ name: string } | { age: number }, "invalid-name" | "invalid-age">
  >();
  expectTypeOf(Result.Zip(sharedFields)).toEqualTypeOf<
    Result<
      { id: number; name: string } | { id: number; age: number },
      "invalid-id" | "invalid-name" | "invalid-age"
    >
  >();
  expectTypeOf<FlattenedOption<NestedOption<number>>>().toEqualTypeOf<number>();
  expectTypeOf<FlattenedOption<RecursiveLeft>>().toEqualTypeOf<
    "left" | "right"
  >();
  expectTypeOf(Option.Collapse(nested)).toEqualTypeOf<Option<number>>();
  expectTypeOf(nested.collapse()).toEqualTypeOf<Option<number>>();

  const isString = (value: string | number): value is string =>
    typeof value === "string";
  expectTypeOf(option.filter(isString)).toEqualTypeOf<Option<string>>();
  expectTypeOf(Option.Filter(isString)(option)).toEqualTypeOf<Option<string>>();
  expectTypeOf(option.filter(Boolean)).toEqualTypeOf<Option<string | number>>();
  expectTypeOf(Option.Filter<string | number>(Boolean)(option)).toEqualTypeOf<
    Option<string | number>
  >();

  const command = Result.Ok<void>(undefined);
  expectTypeOf(Result.Optional(() => 1)(command)).toEqualTypeOf<
    Option<number>
  >();
  expectTypeOf(Result.Optional<void, number>(() => 1)(command)).toEqualTypeOf<
    Option<number>
  >();

  class Missing {
    constructor(readonly code: string) {}
  }
  // @ts-expect-error Constructors are eager error values, so use asResultValue.
  option.asResult(Missing);
  expectTypeOf(option.asResultValue(Missing)).toEqualTypeOf<
    Result<string | number, typeof Missing>
  >();
  expectTypeOf(option.asResult(() => new Missing("missing"))).toEqualTypeOf<
    Result<string | number, Missing>
  >();

  // @ts-expect-error Arrays contain a non-wrapper length property. Use Join.
  Result.Zip([Result.Ok(1)]);
  // @ts-expect-error Arrays contain a non-wrapper length property. Use Join.
  Option.Zip([Option.Some(1)]);
  // @ts-expect-error Zip needs a record object.
  Result.Zip(null);
  // @ts-expect-error Zip needs a record object.
  Option.Zip("invalid");
  // @ts-expect-error A callable record has runtime metadata fields that cannot contain Results.
  Result.Zip(() => Result.Ok(1));
  // @ts-expect-error A callable record has runtime metadata fields that cannot contain Options.
  Option.Zip(() => Option.Some(1));
  // @ts-expect-error A constructor also has non-entry runtime fields.
  Result.Zip(class RecordFactory {});
  expectTypeOf(Result.Zip({ length: Result.Ok(1) })).toEqualTypeOf<
    Result<{ length: number }, never>
  >();
}

// Checked by tsc, not executed by the runtime runner.
export function checkContracts(
  result: Result<number, "input">,
  option: Option<number>,
  mixedOption: Option<number> | Option<string>,
): void {
  expectTypeOf(Result.Ok(1)).toEqualTypeOf<Result<number, never>>();
  expectTypeOf(Result.Fail("failure" as const)).toEqualTypeOf<
    Result<never, "failure">
  >();
  expectTypeOf(result.map(String)).toEqualTypeOf<Result<string, "input">>();
  expectTypeOf(result.map(async (value) => String(value))).toEqualTypeOf<
    Result<Promise<string>, "input">
  >();
  expectTypeOf(Result.Map<number, string>(String)(result)).toEqualTypeOf<
    Result<string, "input">
  >();
  expectTypeOf(
    Result.MapError((error: "input") => ({ error }))(result),
  ).toEqualTypeOf<Result<number, { error: "input" }>>();
  expectTypeOf(
    result.match({ success: (value) => value + 1, failure: (error) => error }),
  ).toEqualTypeOf<number | "input">();
  expectTypeOf(
    result.match({ success: () => {}, failure: () => {} }),
  ).toEqualTypeOf<void>();
  expectTypeOf(
    Result.Match({
      success: (value: number) => value + 1,
      failure: (error: "input") => error,
    })(result),
  ).toEqualTypeOf<number | "input">();

  const nested: Result<Option<number>, "outer"> = Result.Ok(Option.Some(1));
  expectTypeOf(nested.whenNone(() => "missing" as const)).toEqualTypeOf<
    Result<number, "outer" | "missing">
  >();
  expectTypeOf(Result.WhenNone(() => "missing" as const)(nested)).toEqualTypeOf<
    Result<number, "outer" | "missing">
  >();
  expectTypeOf(nested.failSome(() => "exists" as const)).toEqualTypeOf<
    Result<void, "outer" | "exists">
  >();
  expectTypeOf(Result.FailSome((value: number) => value)(nested)).toEqualTypeOf<
    Result<void, "outer" | number>
  >();
  expectTypeOf(result.failSuccess(() => "inverted" as const)).toEqualTypeOf<
    Result<void, "input" | "inverted">
  >();
  expectTypeOf(
    Result.FailSuccess((value: number) => value)(result),
  ).toEqualTypeOf<Result<void, "input" | number>>();

  const first: Result<number, "first"> = Result.Ok(1);
  const second: Result<string, "second"> = Result.Ok("two");
  expectTypeOf(Result.Join([first, second])).toEqualTypeOf<
    Result<[number, string], "first" | "second">
  >();
  expectTypeOf(Result.Tuple([first, second] as const)).toEqualTypeOf<
    Result<[number, string], "first" | "second">
  >();
  expectTypeOf(Result.Join([first, first])).toEqualTypeOf<
    Result<[number, number], "first">
  >();
  const array: Result<number, "first">[] = [first];
  expectTypeOf(Result.Join(array)).toEqualTypeOf<Result<number[], "first">>();
  expectTypeOf(Result.Zip({ first, second })).toEqualTypeOf<
    Result<{ first: number; second: string }, "first" | "second">
  >();
  expectTypeOf(Result.Zip({ value: Result.Ok(1) })).toEqualTypeOf<
    Result<{ value: number }, never>
  >();
  expectTypeOf(Result.Join([])).toEqualTypeOf<Result<[], never>>();

  const key = Symbol("field");
  const symbolic = Result.Zip({ [key]: first });
  expectTypeOf(symbolic.unwrap()[key]).toEqualTypeOf<number>();
  expectTypeOf(
    Option.Tuple([Option.Some(1), Option.Some("two")]),
  ).toEqualTypeOf<Option<[number, string]>>();
  expectTypeOf(
    Option.Join([Option.Some(1), Option.Some("two")] as const),
  ).toEqualTypeOf<Option<[number, string]>>();
  const optionalArray: Option<number>[] = [Option.Some(1)];
  expectTypeOf(Option.Join(optionalArray)).toEqualTypeOf<Option<number[]>>();
  expectTypeOf(Option.Join([])).toEqualTypeOf<Option<[]>>();
  expectTypeOf(Option.Tuple([mixedOption])).toEqualTypeOf<
    Option<[number | string]>
  >();
  expectTypeOf(
    Option.Zip({ first: Option.Some(1), [key]: Option.Some("two") }),
  ).toEqualTypeOf<Option<{ first: number; [key]: string }>>();
  expectTypeOf(Option.Zip({ first: Option.Some(1) } as const)).toEqualTypeOf<
    Option<{ readonly first: number }>
  >();
  expectTypeOf(
    Option.Collapse(Option.Some(Option.Some(Option.Some(1)))),
  ).toEqualTypeOf<Option<number>>();
  expectTypeOf(Option.Some(Option.Some(1)).collapse()).toEqualTypeOf<
    Option<number>
  >();
  expectTypeOf(Option.Collapse(Option.Some(1))).toEqualTypeOf<Option<number>>();
  expectTypeOf(Option.Of<string>(undefined)).toEqualTypeOf<Option<string>>();
  expectTypeOf(Option.Of("value" as string | null | undefined)).toEqualTypeOf<
    Option<string>
  >();
  expectTypeOf(option.get()).toEqualTypeOf<number | null | undefined>();
  expectTypeOf(
    option.match({ some: () => {}, none: () => {} }),
  ).toEqualTypeOf<void>();
  expectTypeOf(
    option.match({ some: () => 1, none: () => "none" }),
  ).toEqualTypeOf<number | string>();
  expectTypeOf(
    Option.Match<number, void>({ some: () => {}, none: () => {} })(option),
  ).toEqualTypeOf<void>();
  expectTypeOf(option.asResult(() => "missing" as const)).toEqualTypeOf<
    Result<number, "missing">
  >();
  const errorValue = () => "missing";
  const callableError = option.asResultValue(errorValue);
  expectTypeOf(callableError.plain().error).toEqualTypeOf<
    typeof errorValue | undefined
  >();
  expectTypeOf(callableError.unwrap()).toEqualTypeOf<number>();
  const command = Result.Ok<void>(undefined);
  expectTypeOf(command.optional(() => 1)).toEqualTypeOf<Option<number>>();
  expectTypeOf(
    Option.Some(Result.Fail("inner" as const)).switch(),
  ).toEqualTypeOf<Result<Option<never>, "inner">>();

  const unknownFailure = Result.Try(() => Promise.resolve(1));
  expectTypeOf(unknownFailure).toEqualTypeOf<
    Promise<Result<number, unknown>>
  >();
  expectTypeOf(
    Result.Try(
      () => 1,
      () => "caught" as const,
    ),
  ).toEqualTypeOf<Promise<Result<number, "caught">>>();
  expectTypeOf(Result.Promise(Promise.resolve(1))).toEqualTypeOf<
    Promise<Result<number, unknown>>
  >();
  expectTypeOf(
    Result.Promise(Promise.resolve(1), () => "caught" as const),
  ).toEqualTypeOf<Promise<Result<number, "caught">>>();

  const plain: ResultPlain<number, "input"> = result.plain();
  if (plain.success) expectTypeOf(plain.value).toEqualTypeOf<number>();
  else expectTypeOf(plain.error).toEqualTypeOf<"input">();

  // @ts-expect-error Result.Plain exposes a read-only discriminant.
  plain.success = true;
  // @ts-expect-error Both match branches are required.
  result.match({ success: (value: number) => value });
  result.match({
    success: (value) => value,
    // @ts-expect-error The failure handler must accept the Result's error type.
    failure: (error: number) => error,
  });
  // @ts-expect-error Some requires a non-nullable payload; nullable input belongs in Of.
  Option.Some(undefined);
  // @ts-expect-error Some requires a non-nullable payload.
  Option.Some(null);
  // @ts-expect-error A possibly missing value cannot be passed to Some.
  Option.Some(option.get());
  // @ts-expect-error map requires a non-nullable output.
  option.map(() => undefined);
  // @ts-expect-error filter requires a synchronous boolean predicate.
  option.filter(async () => true);
  // @ts-expect-error Observer promises would be discarded.
  result.ifSuccess(async (value) => value + 1);
  // @ts-expect-error A non-async callback can still return a promise.
  result.ifFailure(() => Promise.resolve());
  // @ts-expect-error A single async return branch is enough to lose a promise.
  option.ifSome((value) => (value > 0 ? "done" : Promise.resolve("later")));
  // @ts-expect-error A structural thenable is asynchronous too.
  option.ifNone(() => ({
    then(resolve: (value: number) => void) {
      resolve(1);
    },
  }));
  const observeUnknown = (value: number): unknown => value;
  const observeVoid = (value: number): void => {
    void value;
  };
  expectTypeOf(result.ifSuccess(observeUnknown)).toEqualTypeOf<typeof result>();
  expectTypeOf(option.ifSome(observeVoid)).toEqualTypeOf<typeof option>();
  expectTypeOf(option.ifNone(() => ({ then: "data" }))).toEqualTypeOf<
    typeof option
  >();
  expectTypeOf(option.ifNone(() => [1, 2])).toEqualTypeOf<typeof option>();
  expectTypeOf(
    option.match({ some: async (value) => value, none: () => 0 }),
  ).toEqualTypeOf<Promise<number> | number>();
  // @ts-expect-error satisfies an Option input only when the mapper accepts its payload type.
  Option.Map((value: string) => value.length)(option);
  // @ts-expect-error The next map must consume the previous map's string output.
  result.map(String).map((value: number) => value + 1);
  // @ts-expect-error whenNone applies only to Result<Option<T>, E>.
  result.whenNone(() => "missing");
  // @ts-expect-error switch applies only to Option<Result<T, E>>.
  option.switch();
  // @ts-expect-error Typed promise errors require an explicit mapper.
  Result.Promise<number, Error>(Promise.resolve(1));
  // @ts-expect-error Typed captured exceptions require an explicit mapper.
  Result.Try<number, Error>(() => 1);
  // @ts-expect-error A callable error value must use asResultValue, not the factory overload.
  option.asResult<() => string>(() => "error");
  // @ts-expect-error Optional record fields cannot guarantee a complete Zip result.
  Result.Zip({} as { value?: Result<number, string> });
  // @ts-expect-error Optional record fields cannot guarantee a complete Zip result.
  Option.Zip({} as { value?: Option<number> });
  // @ts-expect-error Plain values are not Result entries.
  Result.Tuple([1]);
  // @ts-expect-error Plain values are not Option entries.
  Option.Tuple([1]);
}
