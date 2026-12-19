# ADR-004 Variadic pipe on Option and Result

Status: Accepted

Both wrappers expose the same `pipe(...steps)` contract. A step receives the preceding
output and returns the input of the next step. The receiver is the starting value and an
empty pipeline preserves its identity. The last output may be a wrapper, a plain value, or
a promise. A stage's own combinator controls branch handling and exceptions propagate.

Heterogeneous steps use a variadic tuple. The signature shifts the tuple of outputs by one
position to type each step's input. There is no arity ceiling in the API and no recursive
type required to validate each position. TypeScript requires positional information to prove
that heterogeneous stages line up. An array with a runtime-defined length is supported
when each stage accepts and returns the receiver type.

Named and explicitly typed stages preserve the strongest inference. TypeScript can infer
`unknown` between contextually typed variadic callbacks or for a generic stage's error
parameter. Annotate those stages with the expected input or use existing instance chains
where contextual inference is important.

The implementation runs in the pure core and shares a single iterative loop. The helper
module is internal to the package. The [build](ADR-003-compact-release-artifact.md) includes
its declaration so both public subpaths can resolve the pipe signature.
