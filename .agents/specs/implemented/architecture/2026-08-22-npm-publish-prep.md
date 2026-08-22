# npm Publish Preparation

## Summary

Repository is now publish-ready: MIT license, complete npm metadata across all six packages, GitHub Actions CI, and README badges. Remaining before the first `npm publish`: create the actual GitHub repository (metadata URLs currently point to `github.com/anyconv/anyconv` placeholders) and run `pnpm publish -r`.

## Changes

- `LICENSE` — MIT, copyright "The anyconv authors" (adjust name before publishing if desired)
- All `packages/*/package.json`:
  - `description`, `keywords`, `license: MIT`, `author`
  - `repository` (+ monorepo `directory` field), `homepage`, `bugs`
  - `publishConfig.access = public` (required for scoped packages)
  - `prepublishOnly = pnpm run build` (guards against publishing stale dist)
  - existing `"files": ["dist"]` and `"sideEffects": false` retained
- Root `package.json` — `license: MIT`; stays `private: true`
- `.github/workflows/ci.yml` — Node 20 + pnpm 9: install (frozen lockfile) -> lint -> build -> test on push/PR
- README — CI/license/node badges; Examples section linking docs/EXAMPLES.md; Planned section linking pending proposals

## Publishing checklist (future)

1. Create GitHub repo at the URL in package metadata (or update URLs)
2. `git init`, push, confirm CI green
3. `pnpm publish -r --no-git-checks` from a clean tree (or `pnpm --filter anyconv publish`)
4. First release: umbrella `anyconv@0.1.0` + scoped `@anyconv/*@0.1.0`

## Status

- Date: 2026-08-22
- Outcome: implemented
