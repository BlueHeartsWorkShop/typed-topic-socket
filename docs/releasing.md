# Releasing

[한국어](./releasing.ko.md)

Releases are published from GitHub Actions with npm [Trusted Publishing](https://docs.npmjs.com/trusted-publishers). The workflow authenticates with a short-lived OIDC token, so no npm token is stored.

## One-time setup

1. Trusted publishing can only be configured for a package that already exists on npm. Publish the first version by hand, from a clean checkout:

   ```sh
   pnpm install --frozen-lockfile
   pnpm check
   npm publish --access public
   ```

2. In the package settings on npmjs.com, add a GitHub Actions trusted publisher:
   - Organization: `BlueHeartsWorkShop`
   - Repository: `typed-topic-socket`
   - Workflow filename: `release.yml`
   - Environment: `npm`
3. In the GitHub repository, create an environment named `npm`.
4. Under **Settings → Pages**, set the source to **GitHub Actions** for the documentation site.

Provenance requires a public repository.

## Release a version

1. Update `version` in `package.json`.
2. Move the `Unreleased` entries in `CHANGELOG.md` and `CHANGELOG.ko.md` under the new version.
3. Merge into `main` and wait for CI to pass.
4. Start the release in one of two ways:
   - Push a tag that matches the version:

     ```sh
     git tag v0.2.0
     git push origin v0.2.0
     ```

   - Or run the **Release** workflow manually (`workflow_dispatch`) on `main`. It creates the tag for you.

## What the workflow does

1. Installs dependencies, then runs `pnpm check` and `pnpm docs:build`.
2. Smoke-tests the ESM and CommonJS exports of the core, React, Vue, and Svelte entries.
3. Validates that the tag is `v<package.json version>` and does not point at a different commit.
4. Runs `npm publish --provenance --access public`, skipping it if that version is already on npm.
5. Creates the git tag if needed, then the GitHub Release if it does not exist.

Re-running the workflow after a partial failure is safe for the same commit.
