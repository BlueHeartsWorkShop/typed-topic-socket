# Contributing

Thanks for helping improve `typed-topic-socket`.

## Setup

You need Node.js 20.19 or later and pnpm. The published package itself supports Node.js 20 or later.

```sh
git clone https://github.com/BlueHeartsWorkShop/typed-topic-socket.git
cd typed-topic-socket
pnpm install
```

## Commands

| Command | Purpose |
| --- | --- |
| `pnpm typecheck` | Type-check sources and tests |
| `pnpm test` / `pnpm test:run` | Run Vitest once |
| `pnpm test:watch` | Run Vitest in watch mode |
| `pnpm build` | Build ESM, CommonJS, and declarations into `dist/` |
| `pnpm check` | Type-check, test, and build |
| `pnpm docs:dev` | Serve the documentation site locally |
| `pnpm docs:build` | Build the documentation site |
| `pnpm docs:preview` | Preview the built site |

## Layout

- `src/core/`: framework-independent client, types, and protocol
- `src/react/`, `src/vue/`, `src/svelte/`: adapters
- `test/`: Vitest tests
- `docs/`: VitePress site (`page.md` is English, `page.ko.md` is Korean)

## Guidelines

- Do not add runtime dependencies. Frameworks stay optional peer dependencies.
- Add or update tests for every behavior change.
- Update both English and Korean documentation, and add an entry under `Unreleased` in both changelogs.
- Use neutral domain names in examples, such as `ticker:btc`, `notifications`, `doc:1`, or `metrics:cpu`.
- Write commit messages in the [Conventional Commits](https://www.conventionalcommits.org/) style.

## Pull requests

Open an issue first for large or breaking changes. Before opening a pull request, run:

```sh
pnpm check
pnpm docs:build
```

Contributions are licensed under the [MIT License](./LICENSE). Maintainers can find the release process in [docs/releasing.md](./docs/releasing.md). Report security problems as described in [SECURITY.md](./SECURITY.md), not in public issues.
