# Fix audited TypeScript contracts

Corrected [audit findings](../../knowledge/typescript-audit.md) in the existing Option and
Result methods.

- Zip rejects arrays and primitives at compile time. Result.Zip now unions errors per record
  branch before combining them, including errors from fields present in only one branch.
- Option.asResult rejects constructor types in the eager overload. Use asResultValue for
  constructor-valued errors. Factory callbacks retain their existing lazy behavior.
- Both Join variants report the index in a TypeError when iteration encounters an array hole.
- Static Optional accepts the same input types as the instance method, including void.
- Option.filter and Option.Filter now narrow a type predicate. Boolean predicates keep their
  existing return type.
- FlattenedOption stops on repeated recursive branches and retains their non-Option leaves.

The Zip own-field contract still depends on the object's runtime shape. The legacy asResult
overload still dispatches at runtime if the caller erases callability. Observer methods still
ignore callback return values. The audit describes those boundaries.

Verified source type contracts, focused runtime regressions, and both installed package
consumers with `make verify`.
