# TypeScript contract audit

The audit used Bun 1.4.2 and TypeScript 7.0.2 with strict mode,
`noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes`. Runtime probes checked the
same inputs independently. See the [API conventions](../conventions/typescript.md) for the
maintained contracts.

## Findings

| Priority | Surface | Reproduced behavior | Resolution |
| --- | --- | --- | --- |
| High | `Result.Zip` with union records | When branches had disjoint keys, `keyof T` was `never` and a branch could still fail with its original error. | Error extraction now distributes across branches before indexing. Tests cover disjoint and shared keys. |
| High | `Zip` with inherited or erased fields | Both variants claim an inherited getter is present in the output. Runtime skips it. An extra own field hidden by a narrower structural type can also make `Result.Zip` return an undeclared failure. | Keep the own-field rule. Pass a fresh record with the exact fields required by the caller. TypeScript's structural types give no guarantee about ownness or extra keys. |
| High | `Zip` with arrays or primitives | The former homomorphic constraint accepted arrays without checking `length` and could accept primitive inputs. Both can throw at runtime. | Both signatures require an object and explicitly check every property, including array `length`. Use `Join` for arrays. |
| High | `Option.asResult` | A class constructor satisfied the eager overload and then threw when invoked as a factory. A function hidden behind `object` can still run and produce an error of a different type. | The eager overload now rejects construct-only types. Use `asResultValue` for eager values, including values with erased types. |
| High | `Join` and `Tuple` | `new Array<Option<number>>(1)` and its Result equivalent pass strict checking and throw when iteration visits the hole as `undefined`. | The runtime `TypeError` now identifies the collection and offending index. Dense dynamic input can be built with `Array.from`. |
| High at call sites | `ifSome`, `ifNone`, `ifSuccess`, `ifFailure` | An async callback fits the `void` return type. A rejected promise can go unhandled while the wrapper reports its original branch. Ignoring an entire `Result` also compiles. | For awaited branch work, await the output of `match`. Evaluate type-aware linting separately if consumers need enforcement for ignored promises. |
| Medium | `Option.collapse`, `Option.Collapse` | Calling either on the public recursive alias `NestedOption<number>` produced TS2589. Finite nested Options inferred the payload normally. | Type evaluation now collects leaves while stopping on a repeated branch. Runtime still uses its iterative loop. |
| Medium | `Result.Optional` | The static form rejected a void input even though the instance form accepted it. | Both accept the same input types and retain a non-nullable Option payload. |
| Medium | `Option.filter` and `Option.Filter` | A type predicate over `string \| number` returned the original union in the Option type. | Both forms now narrow guard predicates and retain the existing behavior for boolean callbacks. |
| Low | Null-only inference and legacy error unions | `Option.None()`, `Option.Of(null)`, and `Result.Ok(1).optional(() => null)` infer `Option<{}>`. `failSuccess` includes the original error in its declared union even though an existing failure becomes `Ok(void)`. | Use an explicit payload type at absence-only call sites. Review compatibility before narrowing existing inferred types. |

The distributive error type for union inputs is
`type RecordErrors<T> = T extends object ? ErrorOf<T[keyof T]> : never`.
Structural field erasure requires a caller contract
or a change in how runtime keys are supplied. See [distributive conditional types](https://www.typescriptlang.org/docs/handbook/2/conditional-types.html#distributive-conditional-types)
and [TypeScript's structural compatibility rules](https://www.typescriptlang.org/docs/handbook/type-compatibility.html).

TypeScript treats a callback with a contextual return type of `void` as one whose result is
ignored. For optional type-aware checks, `no-misused-promises` targets an async callback in a void
position and `no-floating-promises` targets a promise that a caller leaves unhandled.
[TypeScript function return types](https://www.typescriptlang.org/docs/handbook/2/functions.html#return-type-void)
and [typescript-eslint promise misuse](https://typescript-eslint.io/rules/no-misused-promises/).

## Reproduce the remaining record-shape limit and sparse-array diagnostic

Save the following scratch file at the repository root. Compile with
`bun run --bun tsc --ignoreConfig --strict --noUncheckedIndexedAccess --exactOptionalPropertyTypes --noEmit --target es2022 --module preserve --allowImportingTsExtensions --pretty false audit.ts`.
The compiler accepts it. Then run `bun audit.ts`.

```ts
import { Option, Result } from "./src/index.ts";

const wide = { visible: Result.Ok(1), hidden: Result.Fail("surprise" as const) };
const narrow: { visible: Result<number, never> } = wide;
console.log(Result.Zip(narrow).plain()); // { success: false, error: "surprise" }

class Fields {
  get count() { return Option.Some(1); }
}
console.log(Option.Zip(new Fields()).unwrap().count); // undefined, typed number

for (const run of [
  () => Option.Join(new Array<Option<number>>(1)),
  () => Result.Join(new Array<Result<number, string>>(1)),
]) {
  try {
    run();
  } catch (error: unknown) {
    console.log(String(error)); // TypeError with the collection and index 0
  }
}
```

## Composition and diagnostic quality

The current contract is in [the pipe decision](decisions/ADR-004-variadic-pipe.md).
The fixed-arity example below records the initial inference experiment.

Instance methods already infer adjacent callback types and point at the incompatible callback.
For instance, `Result.Ok(1).map(String).map((value: number) => value + 1)` reports TS2345 and
shows the produced `string` and the consumer's `number`. Nullable `Option.map` output reports
TS2322, currently against `{}`. The method's JSDoc and the `Some` runtime error identify the
non-nullable requirement. Test narrowing and diagnostics together, since a signature can reject
the right call with an unhelpful diagnostic.

A five-step local prototype used `(input: NoInfer<PreviousOutput>) => NextOutput` for each step.
The example below inferred `Result<string, "missing">` and allowed the same stage twice. Replacing
the first stage's numeric projection with `String` produced TS2345 at the first incompatible
stage, with `Option<string>` and `Option<number>` in the message. A curried `Result.Map` step in
its own positive probe kept the incoming error literal. With a repeated named stage,
the first lambda needed the input annotation shown below. Without it, inference produced
`unknown`. Removing `NoInfer` restored inference for that lambda and moved the mismatch
diagnostic back to the previous stage's return expression. Keep a positive inline inference
test alongside the rejection test. A recursive variadic prototype accepted
annotated functions and rejected incompatible steps, but an unannotated inline chain produced
implicit-parameter errors and a tuple-length diagnostic.

```ts
import { Option } from "./src/index.ts";

type Step<Input, Output> = (input: Input) => Output;

function pipe<A, B, C, D, E, F>(
  value: A,
  first: Step<NoInfer<A>, B>,
  second: Step<NoInfer<B>, C>,
  third: Step<NoInfer<C>, D>,
  fourth: Step<NoInfer<D>, E>,
  fifth: Step<NoInfer<E>, F>,
): F {
  return fifth(fourth(third(second(first(value)))));
}

const double = Option.Map((value: number) => value * 2);
const output = pipe(
  Option.Some(1),
  (input: Option<number>) => input.map((value) => value + 1),
  double,
  double,
  (input) => input.asResultValue("missing" as const),
  (input) => input.map(String),
);
console.log(output.plain()); // { success: true, value: "8" }
```

Whole-wrapper piping calls each stage with the previous stage's full return value. The wrappers'
combinators decide when to skip their callbacks. `map` preserves nested wrappers and promises
as payloads. `match` returns the chosen handler's output directly. The error mapper of `Result.Try`
must return its error synchronously.
[TypeScript NoInfer](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-4.html#the-noinfer-utility-type),
[variadic tuples](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-0.html#variadic-tuple-types),
and [Effect's fixed-arity overloads](https://github.com/Effect-TS/effect/blob/main/packages/effect/src/Function.ts).

The current API supports asynchronous boundaries with `Promise<Result<T, E>>` from
`Result.Try` or `Result.Promise`. `Option` models absence and `Result` retains one failure reason.
An accumulating validation type would require a concrete use case for collecting independent
errors. An asynchronous wrapper would require a concrete need to compose effects beyond
the existing promise boundary. Keep the two current classes for this scope.

## Test review

- Keep unit checks for exact error identity, short-circuit ordering, laziness, reference
  identity, and own symbol and non-enumerable keys. The two offline package-consumer tests
  cover declaration and public import differences that source type tests cannot see.
- Count the subscription to the input thenable in the Promise regression. Counting an
  independently registered callback allowed a probe with two Result subscriptions to pass.
- Use exact identity for null and undefined throwables. A generic `toThrow()` assertion
  also passes when unwrap throws an unrelated value. For absent Option, `UnwrapError` or
  the expected `get()` sentinel gives a stronger assertion than bare `toThrow()`.
- Prefer positive exact-type assertions beside negative tests. `@ts-expect-error` detects
  acceptance of the test line, regardless of which diagnostic used to reject it.
  Use one invalid expression per line. For the most important failures, inspect the
  compiler's code, location, and expected and actual type names. Avoid snapshots of full
  compiler messages unless the wording is part of the acceptance criteria.
- The fixed cases have focused checks for union record errors, constructor values, void
  input, predicate narrowing, recursive collapse, and sparse inputs. Both installed
  distributions check the changed declarations.
