import { Option, Result, UnwrapError } from "outcome";
import { Result as SubpathResult } from "outcome/result";
import {
  Option as SubpathOption,
  UnwrapError as SubpathUnwrapError,
} from "outcome/option";

const success = (
  await SubpathResult.Ok(Option.Some(21))
    .whenNone(() => "missing")
    .andThen((value) => Result.Ok(value * 2))
    .andThenAsync(async (value) => Result.Ok(value))
).unwrap();
const missing = Option.Of(undefined)
  .asResult("missing")
  .orElse((error) => error);
const rejected = (await Result.Try(() => Promise.reject("rejected"))).plain();
if (rejected.success || rejected.error !== "rejected")
  throw new Error("Async contract failed");
if (
  SubpathResult !== Result ||
  SubpathOption !== Option ||
  SubpathUnwrapError !== UnwrapError
) {
  throw new Error("Export identity failed");
}

let unwrapError = false;
try {
  Option.None().unwrap();
} catch (error) {
  unwrapError = error instanceof UnwrapError;
}
if (!(Result.Ok(1) instanceof Result) || !(Option.Some(1) instanceof Option)) {
  throw new Error("Class contract failed");
}
if (Result.Tuple([Result.Ok(1), Result.Ok("two")]).unwrap()[1] !== "two") {
  throw new Error("Tuple contract failed");
}
if (Option.Zip({ count: Option.Some(1) }).unwrap().count !== 1) {
  throw new Error("Zip contract failed");
}
const bump = Option.Map((value: number) => value + 1);
const stages = Array.from({ length: 24 }, () => bump);
const piped = Result.Ok(Option.Some(1)).pipe(
  Result.Unwrap<Option<number>, never>,
  (value: Option<number>) => value.pipe(...stages).unwrap(),
);
if (piped !== 25) throw new Error("Pipe contract failed");
const match = Result.Match({
  success: (value: number) => `value:${value}`,
  failure: (error: string) => `error:${error}`,
});
if (
  match(Result.Ok(1)) !== "value:1" ||
  match(Result.Fail("bad")) !== "error:bad"
) {
  throw new Error("Match contract failed");
}

export const observed = { success, missing, unwrapError };
