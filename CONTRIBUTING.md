# Contributing to InkRivet

Thank you for helping. For anything bigger than a small fix, open an issue first, so that the idea is agreed on before
the work is done.

## Prepare your copy

Follow the [quick start](README.md#quick-start). The browser tests also need Chrome installed.

## Rules

- Everything is written in English: code, comments, tests, docs and the panel. The exceptions are the example
  translations and the messages visitors see in other languages.
- Dependencies between crates point inwards: `core` knows nothing about the rest, and `application` only knows its ports.
- The components in `packages/ui/src/components` come from shadcn and are kept close to the original, so that they can
  be updated.
- A change in behavior comes with a test, and with its part of [`docs/how-it-works.md`](docs/how-it-works.md).
- Never add passwords, keys or data of real people, not even in tests.

## Checks

| Command | What it checks |
| --- | --- |
| `pnpm lint` | Style. `pnpm format` fixes it |
| `pnpm check` | Types, and that the manifest is up to date |
| `pnpm test` | TypeScript tests |
| `cargo clippy --workspace --all-targets -- -D warnings` | Rust style |
| `cargo test --workspace` | Rust tests |
| `pnpm test:e2e` | The whole system in Chrome, which must be installed |
| `pnpm test:worker` | The Worker. Needs `cargo install worker-build --version 0.10.0 --locked` |

GitHub runs all of them on every pull request.

After changing the blocks of a site, run `pnpm --filter "./apps/*" manifest`. After changing the contract, run
`pnpm --filter @inkrivet/client generate`. A migration that was already applied is never edited, not even its comments:
add a new one.

## Commits and pull requests

1. Create a branch from `main`, such as `feature/menu-icons` or `fix/lost-focus`.
2. Keep commits small, with [Conventional Commits](https://www.conventionalcommits.org) messages:
   `feat(editor): copy a section to another page`.
3. Add what users will notice to [`CHANGELOG.md`](CHANGELOG.md), under “Unreleased”.
4. Open the pull request and fill in its template. All the checks must pass.

By contributing, you agree that your work is published under the [MIT license](LICENSE).
