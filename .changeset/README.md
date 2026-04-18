# Changesets

This directory is managed by [changesets](https://github.com/changesets/changesets).

The four publishable packages (`foundry-core`, `harness-mock`, `harness-claude-code`,
`workflows-standard`) are linked, so a bump in any one moves them all to the same version.

To add a changeset:

```sh
pnpm changeset
```

To release:

```sh
pnpm changeset version
pnpm -r publish
```
