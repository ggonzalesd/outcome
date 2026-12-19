# Audit Outcome composition in consumer projects

Reviewed local consumers and added [composition examples and proposals](../../knowledge/consumer-composition.md).
Reproduced a consumer validation exception, compared existing combinators with test-only
prototypes, and verified how strict TypeScript and type-aware ESLint report common mistakes.
The examples run under Bun and the repository typecheck. This audit adds no public API.

## Package distribution

Prepared the compiled `outcome-ts` archive for npm and added Node runtime verification alongside the
installed Bun and TypeScript consumer checks. GitHub Actions can publish the verified archive after
Trusted Publishing is configured. The source-tag package retains the `outcome` name.
Version bumps merged to `main` create a tag and release after verification, then publish the same
archive to npm with Trusted Publishing.
