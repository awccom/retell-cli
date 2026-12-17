# npm Trusted Publishing

This repo publishes `retell-cli` through GitHub Actions and npm Trusted Publishing.

## One-Time npm Setup

In the `retell-cli` package settings on npmjs.com, add a Trusted Publisher:

- Publisher: GitHub Actions
- Organization or user: `awccom`
- Repository: `retell-cli`
- Workflow filename: `publish.yml`
- Environment name: leave blank

npm requires the workflow filename to match exactly and the file must live under `.github/workflows/`.

## Checks

Pull requests and the release workflow run the same `checks.yml` jobs on Node
22.12.0 (the minimum) and Node 24 (the release runtime). Each job runs `npm ci`,
both TypeScript checks, `npm run format:check`, `npm test` and `npm run build`.
These checks need only read access to the repository, not npm publishing access
or a Retell API key. Live end-to-end tests are excluded.

## Release Flow

1. Bump `package.json` and `package-lock.json` together to a version that is not already published.
2. Add a matching `CHANGELOG.md` entry.
3. Merge those changes to `main`.
4. On a `package.json` change, `Publish to npm` runs both checks again on the merged commit. Only after both pass can the publish job use OIDC on GitHub-hosted `ubuntu-latest`. It runs `npm ci` in a fresh checkout and skips versions already on npm. For a new version, `prepublishOnly` rebuilds `dist` before upload.

Manual runs through `workflow_dispatch` use the same checks. Only `main` can publish.
