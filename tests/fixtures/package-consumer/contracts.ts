import { Option, Result } from "outcome";
import type { FlattenedOption, NestedOption, ResultPlain } from "outcome";
import { Result as SubpathResult } from "outcome/result";
import { Option as SubpathOption } from "outcome/option";

type Equal<Left, Right> =
  (<T>() => T extends Left ? 1 : 2) extends <T>() => T extends Right ? 1 : 2
    ? true
    : false;
type Assert<T extends true> = T;

const first: Result<number, "first"> = Result.Ok(1);
const second: Result<string, "second"> = Result.Ok("two");
const tuple = SubpathResult.Tuple([first, second]);
const record = Result.Zip({ first, second });
const optionalTuple = SubpathOption.Tuple([Option.Some(1), Option.Some("two")]);
const nullable = SubpathOption.Of("value" as string | null | undefined);
const nested: Result<Option<number>, "outer"> = Result.Ok(Option.Some(1));
const required = Result.WhenNone(() => "missing" as const)(nested);
const captured = SubpathResult.Try(() => Promise.resolve(1));
const plain: ResultPlain<number, "first"> = first.plain();
const matched = first.match({
  success: (value) => value,
  failure: (error) => error,
});
const chained = first.andThen((value) =>
  value < 0 ? Result.Fail("negative" as const) : Result.Ok(value.toString()),
);
const chainedAsync = first.andThenAsync((value) =>
  value < 0
    ? Result.Fail("negative" as const)
    : Promise.resolve(Result.Ok(value.toString())),
);
const fromVoid = SubpathResult.Optional(() => 1)(Result.Ok<void>(undefined));
const bump = SubpathOption.Map((value: number) => value + 1);
const asText = SubpathOption.Map((value: number) => String(value));
const stages = [bump, bump, bump, bump, bump, bump, asText] as const;
const piped = SubpathOption.Some(1).pipe(...stages);

function zipEither(
  fields:
    { first: Result<number, "first"> } | { second: Result<string, "second"> },
) {
  return SubpathResult.Zip(fields);
}

function keepStrings(input: Option<string | number>) {
  return input.filter((value) => typeof value === "string");
}

export type ConsumerContracts = [
  Assert<Equal<typeof SubpathResult, typeof Result>>,
  Assert<Equal<typeof SubpathOption, typeof Option>>,
  Assert<Equal<typeof tuple, Result<[number, string], "first" | "second">>>,
  Assert<
    Equal<
      typeof record,
      Result<{ first: number; second: string }, "first" | "second">
    >
  >,
  Assert<Equal<typeof optionalTuple, Option<[number, string]>>>,
  Assert<Equal<typeof nullable, Option<string>>>,
  Assert<Equal<typeof required, Result<number, "outer" | "missing">>>,
  Assert<Equal<typeof captured, Promise<Result<number, unknown>>>>,
  Assert<Equal<typeof matched, number | "first">>,
  Assert<Equal<typeof chained, Result<string, "first" | "negative">>>,
  Assert<
    Equal<typeof chainedAsync, Promise<Result<string, "first" | "negative">>>
  >,
  Assert<Equal<FlattenedOption<Option<Option<number>>>, number>>,
  Assert<Equal<FlattenedOption<NestedOption<number>>, number>>,
  Assert<Equal<typeof fromVoid, Option<number>>>,
  Assert<Equal<typeof piped, Option<string>>>,
  Assert<Equal<ReturnType<typeof keepStrings>, Option<string>>>,
  Assert<
    Equal<
      ReturnType<typeof zipEither>,
      Result<{ first: number } | { second: string }, "first" | "second">
    >
  >,
];

// Checked by the consumer compiler, never executed by the runtime test.
export function rejectedUsage(): void {
  // @ts-expect-error Some rejects nullable payloads through the installed subpath.
  SubpathOption.Some(undefined);
  // @ts-expect-error Captured error types require an explicit mapper.
  SubpathResult.Try<number, Error>(() => 1);
  // @ts-expect-error Tuple accepts Result containers, not plain payloads.
  Result.Tuple([1]);
  // @ts-expect-error The public discriminated view is immutable.
  plain.success = false;
  // @ts-expect-error A match must handle failures as well as successes.
  first.match({ success: (value: number) => value });
  // @ts-expect-error The installed Zip declaration accepts records. Arrays use Join.
  SubpathResult.Zip([first]);
  class Missing {}
  // @ts-expect-error Constructor-valued errors must use asResultValue.
  SubpathOption.None().asResult(Missing);
  // @ts-expect-error The final bump cannot consume the Option<string> produced by asText.
  SubpathOption.Some(1).pipe(...stages, bump);
}
