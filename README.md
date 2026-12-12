# GigaLine

GigaLine is an AI software factory. You give it a requirement; it turns that into
tested, shipped code through eight stages, with every prompt, log and decision
recorded and every change pushed under a neutral factory identity.

## The eight stages

1. **intake** - turn a requirement or GitHub issue into a scoped job
2. **understand** - analyse the target repository and the requirement
3. **spec** - write OpenSpec specs and acceptance criteria
4. **tdd** - write failing tests from the spec, then lock them
5. **implement** - write code until the locked tests pass
6. **review** - read-only review of the diff
7. **verify** - gates on a fresh clone, including browser tests
8. **ship** - push to `main`, write `FACTORY.md`, report `done`

## Prerequisites

- Node.js 22+ and pnpm 10
- Git and the GitHub CLI (`gh`), logged in
- Docker Desktop (WSL 2 backend on Windows)
- Playwright Chromium (the model gateway itself runs from the official LiteLLM Docker image)
- An OpenAI-compatible model endpoint and key

## Quick start

```sh
git clone <this repository>
cd gigaline
cp profiles/example.env profiles/local.env   # then fill in real values
pnpm install
npm i -g opencode-ai @fission-ai/openspec
pnpm gateway                                  # starts the model gateway (Docker) on :4000
# set TARGET_REPO in profiles/local.env, then:
pm run factory                                # start the factory and type requirements at its prompt
```

See [INSTRUCTION.md](INSTRUCTION.md) for how to run the factory and start a job.

## Folder map

| Path | Purpose |
| ---- | ------- |
| `gateway/` | LiteLLM gateway config (aliases: planner, coder, reviewer, fast) |
| `.opencode/agents/` | One agent definition per role |
| `workflows/` | The pipeline definition (`factory.yaml`) |
| `scripts/` | Gates, issue watcher, reporter and checks (Node, cross-platform) |
| `profiles/` | `example.env` (placeholders); `local.env` is git-ignored |
| `docs/` | Architecture overview and one page per stage |
| `.github/` | Issue and PR templates, CI, Dependabot |

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
