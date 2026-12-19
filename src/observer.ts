type ThenMethod<Value> = Value extends unknown
  ? "then" extends keyof Value
    ? Extract<Value["then"], (...args: never[]) => unknown>
    : never
  : never;

type ThenWithoutFulfillment<Method> = Method extends (
  ...args: infer Args
) => unknown
  ? [Extract<Args[0], (...args: never[]) => unknown>] extends [never]
    ? Method
    : never
  : never;

// An optional or inconsistently callable then can change the result without changing Awaited<Value>.
type AmbiguousAwait<Value> = Value extends unknown
  ? [ThenMethod<Value>] extends [never]
    ? never
    : Value extends { then: (...args: never[]) => unknown }
      ? [ThenWithoutFulfillment<ThenMethod<Value>>] extends [never]
        ? never
        : Value
      : Value
  : never;

export type UnambiguousAwait<Value> = [AmbiguousAwait<Value>] extends [never]
  ? unknown
  : {
      readonly "Return a value or a thenable with a required then method that accepts a fulfillment callback": never;
    };
// A primitive return is safe even when a generic caller has not resolved its concrete type.
export type ObserverPrimitive =
  void | null | boolean | number | string | bigint | symbol;

// Check the inferred callback rather than a void signature that erases its return.
export type SynchronousReturn<Callback extends (...args: never[]) => unknown> =
  SynchronousValue<
    ReturnType<Callback>,
    "Observer callbacks must be synchronous. Use await match(...) for async work"
  >;

export type SynchronousValue<Value, Message extends string> = [
  ThenMethod<Value>,
] extends [never]
  ? unknown
  : { readonly [Key in Message]: never };
