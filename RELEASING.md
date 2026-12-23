# Release Process

This project uses automated releases with `bumpp` and GitHub Actions.

## How to Release

### 1. Local Release (Recommended)

Run the release script:

```bash
pnpm run release
```

This will:
1. Prompt you to select the version bump (patch/minor/major)
2. Update the version in package.json
3. Generate/update CHANGELOG.md
4. Create a git commit with the version bump
5. Create a git tag
6. Push the commit and tag to GitHub
7. The GitHub Action will automatically publish to npm

### 2. Manual Workflow Trigger

You can also trigger the release workflow manually from GitHub:

1. Go to Actions → Release workflow
2. Click "Run workflow"
3. This will publish the current version to npm

Enable "Dry run" to build and pack the package without publishing it to npm.

## Prerequisites

- You must have push access to the repository
- npm trusted publishing must be configured for this repository on npmjs.com, with the Release workflow and the `npm-publish` environment as the trusted publisher. No npm token is needed.
- Conventional commits are recommended for better changelog generation

## Publishing

The Release workflow publishes to npm with OIDC trusted publishing. It runs in the `npm-publish` environment with `id-token: write`, installs npm 12, packs the built package, and publishes the tarball with `npm publish`.

## Version Bump Guidelines

- **Patch** (x.x.1): Bug fixes, documentation updates
- **Minor** (x.1.0): New features, non-breaking changes
- **Major** (1.0.0): Breaking changes

## Troubleshooting

If the release fails:

1. Check GitHub Actions logs
2. Check that the trusted publisher on npmjs.com matches this repository, the Release workflow file, and the `npm-publish` environment
3. Verify you have proper permissions
4. Make sure all tests pass before releasing