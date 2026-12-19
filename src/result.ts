import { Option } from "./option.ts";
import type {
  ObserverPrimitive,
  SynchronousReturn,
  SynchronousValue,
  UnambiguousAwait,
} from "./observer.ts";
import { runPipe } from "./pipe.ts";
import type { PipeOutput, PipeStep, PipeSteps, RepeatedSteps } from "./pipe.ts";
import type { ZipRecord } from "./zip-record.ts";

type SuccessResult<T> = {
  readonly success: true;
  readonly value: T;
  readonly error?: undefined;
};
const SuccessResult = <T>(value: T): SuccessResult<T> => ({
  success: true,
  value,
});

type FailureResult<E = unknown> = {
  readonly success: false;
  readonly error: E;
  readonly value?: undefined;
};
const FailureResult = <E = unknown>(error: E): FailureResult<E> => ({
  success: false,
  error,
});

/**
 * What `Result.plain()` returns: the same value as a discriminated union, so a caller can narrow it
 * with `if (plain.success)`.
 *
 * The view is frozen; payloads and error values retain their identity and mutability.
 */
export type ResultPlain<T, E = unknown> = SuccessResult<T> | FailureResult<E>;

type ValueOf<R> = R extends Result<infer V, infer _E> ? V : never;
type ErrorOf<R> = R extends Result<infer _V, infer E> ? E : never;
type CaptureErrorMapper<E> = ((this: void, reason: unknown) => E) &
  SynchronousValue<
    E,
    "Return an error value directly. The error mapper must be synchronous"
  >;
type ResultOutput = Result<unknown, unknown>;
type AsyncResultOutput = ResultOutput | PromiseLike<ResultOutput>;
declare const callbackDiagnostic: unique symbol;
type CallbackError<Message extends string> = {
  readonly [callbackDiagnostic]: Message;
};
type TupleValues<T extends readonly Result<unknown, unknown>[]> = {
  -readonly [K in keyof T]: ValueOf<T[K]>;
};
type RecordValues<T> = { [K in keyof T]: ValueOf<T[K]> };
// Distribute before using keyof so branch-specific fields contribute their errors.
type RecordErrors<T> = T extends object ? ErrorOf<T[keyof T]> : never;

/** Model a success value or an expected failure whose error payload callers can handle. */
export class Result<T, E = unknown> {
  private constructor(private readonly _v: ResultPlain<T, E>) {
    Object.freeze(_v);
    Object.freeze(this);
  }

  /** Construct success; an inferred error channel starts as never. */
  static Ok<T>(value: T): Result<T, never>;
  static Ok<T, E>(value: T): Result<T, E>;
  static Ok<T, E = never>(value: T): Result<T, E> {
    return new Result<T, E>(SuccessResult<T>(value));
  }

  /** Construct failure and retain its error value without wrapping it. */
  static Fail<E>(error: E): Result<never, E>;
  static Fail<E, T>(error: E): Result<T, E>;
  static Fail<E, T = never>(error: E): Result<T, E> {
    return new Result<T, E>(FailureResult<E>(error));
  }

  /** Read the frozen discriminated view through a functional call. */
  static Plain<T, E = unknown>(result: Result<T, E>): ResultPlain<T, E> {
    return result.plain();
  }

  /** Extract success or throw the original failure through a functional call. */
  static Unwrap<T, E = unknown>(result: Result<T, E>): T {
    return result.unwrap();
  }

  /**
   * Capture rejection from an existing promise and optionally map the reason synchronously.
   * Use Try to capture errors from a deferred expression that constructs the promise.
   */
  static Promise<T>(
    promise: PromiseLike<T>,
  ): Promise<Result<Awaited<T>, unknown>>;
  static Promise<T, E>(
    promise: PromiseLike<T>,
    mapError: CaptureErrorMapper<E>,
  ): Promise<Result<Awaited<T>, E>>;
  static async Promise<T>(
    promise: PromiseLike<T>,
    mapError?: (this: void, reason: unknown) => unknown,
  ): Promise<Result<Awaited<T>, unknown>> {
    return Result.capture(() => promise, mapError);
  }

  /**
   * Await a deferred callback and capture synchronous throws and rejected return values.
   * A thenable must expose a callable then that accepts a fulfillment callback.
   * The optional synchronous error mapper runs on failure. If it throws, the returned promise rejects.
   */
  static Try<T>(
    fn: ((this: void) => T) & UnambiguousAwait<T>,
  ): Promise<Result<Awaited<T>, unknown>>;
  static Try<T, E>(
    fn: ((this: void) => T) & UnambiguousAwait<T>,
    mapError: CaptureErrorMapper<E>,
  ): Promise<Result<Awaited<T>, E>>;
  static Try<T>(
    fn: (this: void) => T,
    mapError?: (this: void, reason: unknown) => unknown,
  ): Promise<Result<Awaited<T>, unknown>> {
    return Result.capture(fn, mapError);
  }

  private static async capture<T>(
    fn: (this: void) => T,
    mapError?: (this: void, reason: unknown) => unknown,
  ): Promise<Result<Awaited<T>, unknown>> {
    try {
      return Result.Ok(await fn());
    } catch (error: unknown) {
      return Result.Fail(mapError ? mapError(error) : error);
    }
  }

  /** Build a lazy Option-required conversion without losing the outer error type. */
  static WhenNone<X>(
    fn: (this: void) => X,
  ): <T extends NonNullable<unknown>, E>(
    result: Result<Option<T>, E>,
  ) => Result<T, X | E>;
  static WhenNone<T extends NonNullable<unknown>, E, X>(
    fn: (this: void) => X,
  ): (result: Result<Option<T>, E>) => Result<T, X | E>;
  static WhenNone<X>(fn: (this: void) => X) {
    return <T extends NonNullable<unknown>, E>(
      result: Result<Option<T>, E>,
    ): Result<T, X | E> => result.whenNone(fn);
  }

  /** Build a presence rejection that preserves existing failures and succeeds with void on absence. */
  static FailSome<T extends NonNullable<unknown>, X>(
    fn: (this: void, value: T) => X,
  ): <E>(result: Result<Option<T>, E>) => Result<void, X | E>;
  static FailSome<T extends NonNullable<unknown>, E, X>(
    fn: (this: void, value: T) => X,
  ): (result: Result<Option<T>, E>) => Result<void, X | E>;
  static FailSome<T extends NonNullable<unknown>, X>(
    fn: (this: void, value: T) => X,
  ) {
    return <E>(result: Result<Option<T>, E>): Result<void, X | E> =>
      result.failSome(fn);
  }

  /** Build the reference success/failure inversion with a void success type. */
  static FailSuccess<T, X>(
    fn: (this: void, value: T) => X,
  ): <E>(result: Result<T, E>) => Result<void, X | E>;
  static FailSuccess<T, E, X>(
    fn: (this: void, value: T) => X,
  ): (result: Result<T, E>) => Result<void, X | E>;
  static FailSuccess<T, X>(fn: (this: void, value: T) => X) {
    return <E>(result: Result<T, E>): Result<void, X | E> =>
      result.failSuccess(fn);
  }

  /** Build a success-to-Option projection; failures become absence. */
  static Optional<T, U extends NonNullable<unknown>>(
    fn: (this: void, value: T) => U | null | undefined,
  ): <E>(result: Result<T, E>) => Option<U> {
    return <E>(result: Result<T, E>) => result.optional(fn);
  }

  /** Build a success projection while inferring the incoming error type when applied. */
  static Map<T, V>(
    fn: (this: void, value: T) => V,
  ): <E>(result: Result<T, E>) => Result<V, E>;
  static Map<T, V, E>(
    fn: (this: void, value: T) => V,
  ): (result: Result<T, E>) => Result<V, E>;
  static Map<T, V>(fn: (this: void, value: T) => V) {
    return <E>(result: Result<T, E>): Result<V, E> => result.map(fn);
  }

  /** Build an error projection while inferring the incoming value type when applied. */
  static MapError<E, N>(
    fn: (this: void, error: E) => N,
  ): <T>(result: Result<T, E>) => Result<T, N>;
  static MapError<E, N, T>(
    fn: (this: void, error: E) => N,
  ): (result: Result<T, E>) => Result<T, N>;
  static MapError<E, N>(fn: (this: void, error: E) => N) {
    return <T>(result: Result<T, E>): Result<T, N> => result.mapError(fn);
  }

  /** Build an exhaustive branch handler, permitting different outputs or void. */
  static Match<T, E, U, V = U>(patterns: {
    success: (value: T) => U;
    failure: (error: E) => V;
  }): (result: Result<T, E>) => U | V {
    return (result: Result<T, E>) => result.match(patterns);
  }

  /**
   * Combine a dense tuple or array by index. Return the first failure with its original error.
   * @throws {TypeError} If iteration encounters a sparse slot.
   */
  static Join<const T extends readonly Result<unknown, unknown>[]>(
    results: T,
  ): Result<TupleValues<T>, ErrorOf<T[number]>> {
    const values: unknown[] = [];
    const length = results.length;
    for (let index = 0; index < length; index++) {
      const result = results[index];
      if (result === undefined) {
        throw new TypeError(`Result.Join expected a Result at index ${index}.`);
      }
      const plain = result.plain();
      if (!plain.success) {
        // Each encountered error comes from a member of the input tuple.
        return Result.Fail(plain.error as ErrorOf<T[number]>);
      }
      values.push(plain.value);
    }
    // Every input contributes exactly one value at the same position before success is returned.
    return Result.Ok(values as TupleValues<T>);
  }

  /** Explicit tuple spelling; Join remains available for existing callers. */
  static Tuple<const T extends readonly Result<unknown, unknown>[]>(
    results: T,
  ): Result<TupleValues<T>, ErrorOf<T[number]>> {
    return Result.Join(results);
  }

  /**
   * Combine required own record fields, including symbols and non-enumerable fields.
   * Inherited properties are skipped. Pass a record whose own fields match its declared shape.
   * Return the first failure with its original error. Use Join for arrays and tuples.
   */
  static Zip<
    // Key remapping checks array properties such as length as well as their elements.
    T extends object & { [K in keyof T as K]-?: Result<unknown, unknown> },
  >(results: T & ZipRecord<T>): Result<RecordValues<T>, RecordErrors<T>> {
    const entries: [PropertyKey, unknown][] = [];
    for (const key of Reflect.ownKeys(results)) {
      const result = results[key as keyof T].plain();
      if (!result.success) return Result.Fail(result.error as RecordErrors<T>);
      entries.push([key, result.value]);
    }
    // All own input fields have been visited. fromEntries safely handles symbol and __proto__ keys.
    return Result.Ok(Object.fromEntries(entries) as RecordValues<T>);
  }

  /** Extract success or throw the original error value. Use plain or match to handle both branches. */
  unwrap(this: this): T {
    if (this._v.success) {
      return this._v.value;
    }
    throw this._v.error;
  }

  /** Expose a frozen discriminated view without copying or freezing its payload. */
  plain(this: this): ResultPlain<T, E> {
    return this._v;
  }

  /** Require presence inside successful Option; compute a missing error only on absence. */
  whenNone<T extends NonNullable<unknown>, E, X>(
    this: Result<Option<T>, E>,
    fn: (this: void) => X,
  ): Result<T, X | E> {
    if (!this._v.success) return Result.Fail<E, T>(this._v.error);
    return this._v.value.asResult(fn);
  }

  /** Fail on presence, succeed without a value on absence, and preserve an existing failure. */
  failSome<T extends NonNullable<unknown>, E, X>(
    this: Result<Option<T>, E>,
    fn: (this: void, value: T) => X,
  ): Result<void, X | E> {
    if (!this._v.success) return Result.Fail<E, void>(this._v.error);

    const option = this._v.value.get();
    if (option !== null && option !== undefined)
      return Result.Fail<X, void>(fn(option));

    return Result.Ok<void, X>(undefined);
  }

  /** Preserve the reference inversion: success becomes failure; an existing failure becomes Ok(void). */
  failSuccess<X>(
    this: this,
    fn: (this: void, value: T) => X,
  ): Result<void, X | E> {
    if (this._v.success) return Result.Fail<X, void>(fn(this._v.value));
    return Result.Ok<void, X>(undefined);
  }

  /** Project successful nullable output into Option; discard an existing failure as absence. */
  optional<U extends NonNullable<unknown>>(
    this: this,
    fn: (this: void, value: T) => U | null | undefined,
  ): Option<U> {
    if (this._v.success) {
      const result = fn(this._v.value);
      return Option.Of(result);
    }
    return Option.None<U>();
  }

  /** Transform only success; callback exceptions propagate and the error channel is retained. */
  map<V>(this: this, fn: (this: void, value: T) => V): Result<V, E> {
    if (this._v.success) {
      return Result.Ok(fn(this._v.value));
    }
    return Result.Fail(this._v.error);
  }

  /**
   * Run the next Result-producing step only on success and keep either step's error.
   * Callback exceptions propagate. Use andThenAsync for a step that returns a promise.
   */
  andThen<R extends ResultOutput>(
    this: this,
    next: (this: void, value: T) => R,
  ): Result<ValueOf<R>, E | ErrorOf<R>>;
  // Keep the inference overload first and give invalid returns an actionable diagnostic.
  andThen(
    this: this,
    next: (
      this: void,
      value: T,
    ) => ResultOutput &
      CallbackError<"Return a Result from andThen or use andThenAsync for promises">,
  ): ResultOutput;
  andThen(
    this: this,
    next: (this: void, value: T) => ResultOutput,
  ): ResultOutput {
    return this._v.success ? next(this._v.value) : Result.Fail(this._v.error);
  }

  /**
   * Run the next step only on success and await its Result. Either step's error is retained.
   * Thrown exceptions and rejected promises reject the returned promise. Use Result.Try to capture them.
   */
  andThenAsync<R extends AsyncResultOutput>(
    this: this,
    next: (this: void, value: T) => R,
  ): Promise<Result<ValueOf<Awaited<R>>, E | ErrorOf<Awaited<R>>>>;
  andThenAsync(
    this: this,
    next: (
      this: void,
      value: T,
    ) => AsyncResultOutput &
      CallbackError<"Return a Result or a promise of a Result from andThenAsync">,
  ): Promise<ResultOutput>;
  async andThenAsync(
    this: this,
    next: (this: void, value: T) => AsyncResultOutput,
  ): Promise<ResultOutput> {
    return this._v.success ? next(this._v.value) : Result.Fail(this._v.error);
  }

  /** Pass this Result through any number of typed steps and return the last output. */
  pipe(this: this): this;
  pipe<Output>(this: this, step: (this: void, input: this) => Output): Output;
  pipe<const Steps extends readonly ((this: void, input: this) => this)[]>(
    this: this,
    ...steps: Steps & RepeatedSteps<Steps>
  ): this;
  pipe<const Outputs extends readonly [unknown, unknown, ...unknown[]]>(
    this: this,
    ...steps: PipeSteps<this, Outputs>
  ): PipeOutput<Outputs>;
  pipe(this: this, ...steps: PipeStep[]): unknown {
    return runPipe(this, steps);
  }

  /** Transform only failure; callback exceptions propagate and the value channel is retained. */
  mapError<N>(this: this, fn: (this: void, error: E) => N): Result<T, N> {
    if (!this._v.success) {
      return Result.Fail(fn(this._v.error));
    }
    return Result.Ok(this._v.value);
  }

  /** Return the active handler's output; propagate exceptions and leave promises untouched. */
  match<U, V = U>(
    this: this,
    patterns: {
      success: (value: T) => U;
      failure: (error: E) => V;
    },
  ): U | V {
    return this._v.success
      ? patterns.success(this._v.value)
      : patterns.failure(this._v.error);
  }

  /** Observe success synchronously and return this instance. Use match for async work. */
  ifSuccess<Callback extends (this: void, value: T) => unknown>(
    this: this,
    fn:
      | (Callback & SynchronousReturn<NoInfer<Callback>>)
      | ((this: void, value: T) => ObserverPrimitive),
  ): this {
    if (this._v.success) {
      fn(this._v.value);
    }
    return this;
  }

  /** Observe failure synchronously and return this instance. Use match for async work. */
  ifFailure<Callback extends (this: void, error: E) => unknown>(
    this: this,
    fn:
      | (Callback & SynchronousReturn<NoInfer<Callback>>)
      | ((this: void, error: E) => ObserverPrimitive),
  ): this {
    if (!this._v.success) {
      fn(this._v.error);
    }
    return this;
  }

  /** Extract success or compute a fallback value from failure, without another Result wrapper. */
  orElse(this: this, fn: (this: void, error: E) => T): T {
    if (!this._v.success) {
      return fn(this._v.error);
    }
    return this._v.value;
  }

  /** Extract success or lazily map failure to a thrown Error. */
  orElseThrow<N extends Error>(this: this, fn: (this: void, error: E) => N): T {
    if (!this._v.success) {
      throw fn(this._v.error);
    }
    return this._v.value;
  }
}
