# Outcome in consumer projects

The [executable examples](../../tests/unit/consumer-composition.test.ts) adapt real consumer
code to small in-memory cases. They run with Bun and also go through the strict TypeScript
contract checks. The prototypes live in the test file and use Outcome's existing public API.

## Where Outcome is used

| Local checkout | Manifest | Sampled use |
| --- | --- | --- |
| `projects/games` | v0.1.1, via the Bun catalog | Game and player use cases, SDK and web API failures |
| `projects/games-vite-fix` | v0.1.1, via the Bun catalog | Overlapping Games checkout. Counted separately in the search and sampled through Games |
| `delivery` | v0.1.1, via the Bun catalog | Repositories returning `Result<Option<T>, E>`, application use cases, HTTP guards |
| `gamemaker/bastion/web` | v0.2.0 | Scene and particle lifecycles, startup, gameplay lookups |
| `experiments/physics-rapier3d` | v0.1.1 | Configuration read, decoding and validation |
| `libs/tests/bun-libs` | v0.1.1 | Small package consumer |

Versions reflect the manifests inspected. The examples use the current Outcome checkout.
In particular, `Result.match` needs v0.2.0 or later and `pipe` is a working-tree change.
The consumer examples are stand-alone. No consumer build or dependency update was required.

## Delivery can use the existing presence conversion

In `apps/api/src/modules/catalog/application/use-case/get-menu.use-case.ts:40`, the repository
already distinguishes a failed lookup from a successful lookup with no store. The use case
unpacks both wrappers and reconstructs each failure. Convert absence once and keep the
existing repository error by identity.

```ts
const store = (await stores.findById(storeId))
  .whenNone(() => new StoreNotFoundError(storeId))
  .plain();

if (!store.success) return Result.Fail(store.error);

return (await products.listByStore(storeId)).map((items) => ({
  store: store.value,
  sections: groupBySection(items),
}));
```

With the async prototype as a method, the forwarding branch also disappears.

```ts
return (await stores.findById(storeId))
  .whenNone(() => new StoreNotFoundError(storeId))
  .andThenAsync(async (store) =>
    (await products.listByStore(storeId)).map((items) => ({
      store,
      sections: groupBySection(items),
    })),
  );
```

The product query stays lazy. A missing store produces `StoreNotFoundError`, the lookup
failure keeps its original error, and the return signature checks new product-query errors.
`Result.Join` is useful when the inputs already exist. Starting both queries early would
change the behavior here.

## Games registration can remove two layers of forwarding

In `apps/web/src/modules/play/features/consent/api/registrations.ts:25`, registration first
forwards an API failure, then builds an `Option<Result<string, PlatformError>>` to extract the
player ID. `whenNone` already expresses the conversion and retains the original API error.

```ts
register: async () =>
  (await flatten(() => route().put()))
    .map(({ player }) => Option.Of(player).map(({ id }) => id))
    .whenNone(() => PLATFORM_ERROR.UNAVAILABLE),
```

The synchronous prototype makes the fallible projection one step.

```ts
register: async () =>
  (await flatten(() => route().put())).andThen(({ player }) =>
    Option.Of(player).map(({ id }) => id).asResultValue(PLATFORM_ERROR.UNAVAILABLE),
  ),
```

In the same project, `apps/api/src/modules/identity/application/use-case/login.use-case.ts:121`
uses `option.map(project).collapse()` for a credential projection that can be absent. A
one-level Option combinator would express the existing intent directly. Keep `collapse` for
recursive unwrapping and retain the explicit early returns around retries, cleanup and
transactions. For example, the loop in `activate-game-version.use-case.ts:70` reads clearly
as a sequence of guards and a conditional retry.

## Physics exposes an exception boundary bug

`src/domain/config-json.ts:23` promises that `loadConfig` returns a ConfigError on validation
failure. Calling the actual function with a throwing validator rejected the promise with
that original error. Reading and JSON decoding run inside `Result.Try`. The validator runs
inside ordinary `map`, which propagates the exception.

Keep the read and JSON error handling, narrow the decoded result, then include validation in
its own boundary. This preserves the existing codes and handles a thrown validator as well
as a nullable validation result.

```ts
const decoded = json.plain();
if (!decoded.success) return Result.Fail(decoded.error);

const validated = await Result.Try(
  () => Option.Of(parse(configCandidate(decoded.value))),
  () => "invalid-config" as const,
);
return validated.whenNone(() => "invalid-config" as const);
```

The fixture also shows how a consumer can attach `cause` before mapping to its UI error code.
TypeScript can check the error codes and handler coverage. Callback types cannot express that
a function never throws. Keep the read, decode and validation boundaries explicit.

## Bastion needs an error policy at the call site

`src/engine/particles/particle-system.ts:3` exposes finite error codes for particle-handle
operations. `src/game/projectiles/fire.ts:49` calls `transfer().unwrap()`, so a failed transfer
throws the original string. Use `match` and an exhaustive handler table where recovery is
supported. If it is an invariant, `orElseThrow` can add operation context while keeping the
original cause. Make the choice at the call site, since Outcome cannot establish whether a
mutable handle is still active after it has been transferred.

```ts
const messages = {
  inactive: "The particle group has already been transferred or released",
  busy: "The particle group is being updated",
  "not-empty": "The particle group still contains particles",
} satisfies Record<ParticleGroupError, string>;

const trail = trailParticles
  ? trailParticles.transfer().orElseThrow(
      (cause) => new Error(`Transfer firework trail failed. ${messages[cause]}`, { cause }),
    )
  : system.createGroup();
```

The table must name every code in the shared error type, even when a particular implementation
can only produce a subset. Tighten the consumer's operation-specific union if that distinction
matters to callers. See the [TypeScript documentation for satisfies][satisfies].

## Design to prototype first

Introduce one composition concept, chaining a dependent operation on success. Method names
below are proposals. The fixtures validate the implementations with local functions.

- `result.andThen` accepts a callback returning `Result`. The current error and the callback
  errors form a union. A previous failure skips the callback. A raw or promised return gets a
  compiler error on the callback. `map` continues to transform a payload, including cases where
  a nested wrapper is intentional.
- `result.andThenAsync` accepts a callback returning `Result` or `PromiseLike<Result>` and always
  returns `Promise<Result>`, including when the callback is skipped. A single overload that
  chooses the return shape from the callback would have no callback output to inspect on an
  existing failure. Callback exceptions become promise rejections. Capture and map expected
  rejections explicitly with `Result.Try`.
- `option.flatMap` is the same one-level composition for absence. The callback returns `Option`.
  The Games projection is a concrete use case, with less observed repetition than Result.

Infer the complete returned `Result` as `R`. Distributive conditional types over `R` extract
success and failure independently. A plain `Result<U, F>` callback parameter rejected a
conditional callback producing `Result<string, never> | Result<number, never>` in the local
compiler. `NoInfer` in the callback parameter makes the receiver establish the input type,
so an incompatible callback receives the diagnostic. The prototypes also preserve distinct
errors from conditional branches. [TypeScript conditional types][conditional] explain the
mechanism.

Effect documents separate payload mapping and dependent composition. neverthrow implements
error unions while placing async sequencing in a separate class. Outcome can keep that
union behavior using native promises and its two existing wrappers.
[Effect pipelines][effect] and [neverthrow async implementation][neverthrow].

Keep arbitrary wrapper-to-output pipelines in `pipe`. A compiler probe reproduced the
error-channel widening with a reusable generic `Result.Map` step. Give that stage a concrete
input with the actual error union or instantiate its returned generic function before using it
in a heterogeneous pipeline. Avoid accepting an inferred `unknown` in place of a domain error
just to shorten a call.

## Diagnostics that belong in consumer tooling

A local ESLint probe with Delivery's installed typescript-eslint flagged a promise returned to
`ifSuccess` and a discarded promise. It accepted a bare Result, an awaited but discarded
`Promise<Result>`, and `unwrap`. TypeScript also accepts those expressions. A consumer lint rule
can report unused Outcome results, including after `await`, and suggest
“Return the Result or handle both branches with match or plain”. An optional rule for `unwrap`
in domain/application code should respect deliberate throws in tests and presentation adapters.
Delivery already distinguishes those layers in its `no-throw-in-core` rule. Its store
presentation guard deliberately unwraps to hand the failure to the HTTP error handler.

Start consumer guidance with three patterns and a bad call for each: map a payload, chain a
fallible step, and handle a failure at a boundary. Use explicit `Result<T, E>` return types at
exported use cases and use exhaustive maps for closed error codes at presentation boundaries.
The proposed Outcome lint rule would also catch discarded results after awaiting an async call. An
imprecise rule that treats every `map` returning Result as a mistake would also flag deliberate
nesting. [no-misused-promises][misused] and [no-floating-promises][floating].

[satisfies]: https://www.typescriptlang.org/docs/handbook/release-notes/typescript-4-9.html#the-satisfies-operator
[conditional]: https://www.typescriptlang.org/docs/handbook/2/conditional-types.html#distributive-conditional-types
[effect]: https://effect.website/docs/v3/getting-started/building-pipelines/#flatmap
[neverthrow]: https://github.com/supermacro/neverthrow/blob/master/src/result-async.ts
[misused]: https://typescript-eslint.io/rules/no-misused-promises/
[floating]: https://typescript-eslint.io/rules/no-floating-promises/
