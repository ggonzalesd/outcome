# Add variadic pipe to Option and Result

Added `pipe(...steps)` to both wrappers. Heterogeneous pipelines use a variadic tuple with
no fixed arity. Homogeneous arrays of receiver-to-receiver functions are also supported.
The receiver is returned by identity for an empty pipeline.

Type contracts cover long chains, mismatches late in a chain, union outputs, and dynamic
arrays. Runtime tests cover ordering, empty pipes, and promise and exception propagation.
Both offline package consumers check the public methods and their declaration imports.

See the [pipe decision](../../knowledge/decisions/ADR-004-variadic-pipe.md) for inference limits.
