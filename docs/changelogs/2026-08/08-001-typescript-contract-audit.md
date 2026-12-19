# Audit TypeScript contracts and strengthen checks

Reviewed the current Option and Result call patterns against the strict compiler and runtime.
The [TypeScript contract audit](../../knowledge/typescript-audit.md) records reproducible
collection, callback, and inference gaps along with a five-stage composition experiment.

Clarified public JSDoc for collection inputs, observers, error values, exception capture, and
unwrap. Added type contracts for nullable reads and maps, sync filters, heterogeneous map stages,
conversion, and promise payloads. Runtime tests now check the original null and undefined errors
and count actual subscriptions made by Result.Promise.

Validation used Bun 1.4.2, TypeScript 7.0.2, and `make verify`.
