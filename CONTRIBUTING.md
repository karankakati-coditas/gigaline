# Contributing to GigaLine

## Branching

- `main` is always releasable. Create short-lived branches named
  `feat/<topic>`, `fix/<topic>` or `docs/<topic>` and open a pull request.
- The factory itself may push directly to `main` using the factory identity.

## Commit messages

Follow [Conventional Commits](https://www.conventionalcommits.org/):
`feat:`, `fix:`, `docs:`, `chore:`, `ci:`.

## Running checks locally

Requires Node 22+ and pnpm 10.

```sh
pnpm install
pnpm lint
pnpm check
```

## Ground rules

- Never commit secrets. Project-specific values go in `profiles/local.env`.
- Do not add organization or client names anywhere in this repository.
- Keep scripts in Node so they run on any OS.
