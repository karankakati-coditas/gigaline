# GigaLine

GigaLine is an AI software factory. You give it a requirement (typed at a prompt, submitted
from another terminal, or opened as a GitHub issue); it runs an eight-stage pipeline against a
target repository and pushes tested code under a neutral factory identity. Every prompt, log and
decision is recorded, and progress is reported live to the Factory Floor screen.

Phase 1 status: complete (`v0.1.0` plus later fixes). It runs on a single Windows machine
(PowerShell, Docker Desktop with the WSL 2 backend). See
[docs/architecture.md](docs/architecture.md) for the design and
[Known limitations](#known-limitations) before pointing it at a real project.

## How it fits together

```
requirement (prompt / submit / GitHub issue)
        |
  scripts/factory.mjs  --->  Archon (workflows/factory.yaml, 8 stages)
        |                          |
  scripts/report.mjs               v
  (Factory Floor)            Pi agent runtime
                                   |
                          LiteLLM gateway (Docker, :4000)
                          aliases: planner, coder, reviewer, fast
                                   |
                          your OpenAI-compatible model endpoint
```

| Component | Role |
| --------- | ---- |
| `scripts/factory.mjs` | Long-running factory: preflight checks, prompt, job queue, issue watcher, reporter. |
| `scripts/run-factory.mjs` | Single scripted run (one requirement, then exit). |
| Archon 0.19.0 | Executes `workflows/factory.yaml` as a DAG of shell and AI nodes. |
| Pi 0.74.2 | Agent runtime Archon calls for every AI node (`provider: pi`, `model: litellm/<alias>`). |
| LiteLLM (Docker) | One local OpenAI-compatible endpoint with four aliases; retries and usage history. |
| OpenSpec | Spec changes and acceptance criteria in the target repo. |
| Playwright | Browser tests in the `final` gate, when the target has a Playwright config. |

OpenCode and the agent files in `.opencode/agents/` are installed and tested but **not used by the
pipeline**; the pipeline's role prompts are inline in `workflows/factory.yaml`.

## The eight stages

| # | Stage | What happens | Alias |
| - | ----- | ------------ | ----- |
| 1 | intake | Turn the requirement or issue into a scoped job | `fast` |
| 2 | understand | Analyse the target repository (read-only by instruction) | `planner` |
| 3 | spec | Write `openspec/changes/job/spec.md` with testable acceptance criteria | `planner` |
| 4 | tdd | Write failing tests, then commit spec and tests as `test: ...` (locked) | `coder` |
| 5 | implement | Smallest change that makes the locked tests pass | `coder` |
| 6 | review | Findings by severity (read-only by instruction) | `reviewer` |
| 7 | verify | `node --test`, then the `test-integrity` gate | shell |
| 8 | ship | Commit as the factory identity and push to `FACTORY_PUSH_REF` | shell |

A failing stage stops the job. There is no automatic retry yet. One page per stage is in [docs/](docs/).

## Prerequisites

Install these first. Windows 11, PowerShell.

- **Node.js 22+** and **pnpm 10**
- **Git** and the **GitHub CLI** (`gh`), logged in with a token that can read and write repository
  contents (and workflows, if you push CI files). Run `gh auth setup-git` so git uses it.
- **Docker Desktop** with the WSL 2 backend, set to start on sign-in so the gateway returns after a reboot.
  Check that your organisation's Docker Desktop licence covers the machine.
- **Archon 0.19.0** (installs to `~/.archon/`)
- **Pi 0.74.2** (`@earendil-works/pi-coding-agent`), with `~/.pi/agent/models.json` pointing at the
  local gateway (see [Configure Pi](#configure-pi))
- **OpenSpec 2.4.0** (global npm)
- **Playwright Chromium**, only if your target has browser tests
- An **OpenAI-compatible model endpoint** and key. Private code is sent to this endpoint through the
  gateway, so confirm that is acceptable.
- Optional: a **Postgres 17** container on port 5433 for per-alias usage history
- Optional: a Factory Floor URL, token and team id for live reporting

If `C:\Program Files\nodejs` is not writable, install global npm packages with
`--prefix %APPDATA%\npm` and make sure that folder is on `PATH`:

```powershell
npm i -g --prefix "$env:APPDATA\npm" @fission-ai/openspec @earendil-works/pi-coding-agent
```

## Setup

```powershell
git clone <this repository>
cd gigaline
pnpm install
Copy-Item profiles/example.env profiles/local.env   # then fill in real values
```

`profiles/local.env` is git-ignored and is the only place real hosts and tokens live.

| Variable | Purpose |
| -------- | ------- |
| `MODEL_BASE`, `MODEL_ID`, `MODEL_KEY` | Upstream OpenAI-compatible endpoint, model, key. `MODEL_ID` switches all four aliases. |
| `LITELLM_MASTER_KEY` | Gateway key. Any random string. |
| `DATABASE_URL` | Optional. Postgres for usage history. Use `localhost`; the gateway container rewrites it to `host.docker.internal`. |
| `TARGET_REPO` | Local path of the cloned target repository. |
| `ISSUE_LABEL` | Only issues with this label are pulled in (default `story`). |
| `FACTORY_PUSH_REF` | Branch the factory pushes to (default `main`; use a trial branch for early runs). |
| `FACTORY_URL`, `FACTORY_TOKEN`, `TEAM_ID` | Factory Floor reporting. |
| `FACTORY_GIT_NAME`, `FACTORY_GIT_EMAIL` | Identity for factory commits (default `GigaLine Bot`). |

### Configure Pi

Pi does not resolve the API key as an environment variable name, so `~/.pi/agent/models.json` must
contain the actual local gateway key (the value of `LITELLM_MASTER_KEY`) and the gateway base URL
`http://localhost:4000/v1`, with the four aliases as models under a `litellm` provider. This file lives
in your home folder, never in a repository, and the key only works against the local gateway.

Archon's `~/.archon/config.yaml` should default to assistant `pi`, model `litellm/coder`.

## Run

1. Start Docker Desktop, then the gateway:

   ```powershell
   pnpm gateway
   curl http://localhost:4000/health/liveliness
   ```

   The gateway runs from the official image `ghcr.io/berriai/litellm:main-stable` (about 800 MB first
   download) with `gateway/config.yaml` mounted read-only. It is not run via `pip` because LiteLLM's
   database mode does not start on Windows that way.

2. Clone the target repository and set `TARGET_REPO` in `profiles/local.env`. It must be a git repo with an
   `origin` remote and a clean working tree.

3. Start the factory:

   ```powershell
   pnpm factory
   ```

   It checks the target repo, the gateway and your GitHub login, clears stale records from a crashed
   run, starts the reporter and the issue watcher, and shows a prompt. Flags override `local.env`:
   `--repo <path>`, `--label story`, `--push-branch main`.

4. Give it requirements. Jobs run one at a time, in arrival order.
   - **At the prompt:** type a requirement. `/file <path>` reads a text file; `/paste` takes several
     lines (end with a line containing only a dot).
   - **From another terminal:** `pnpm submit "requirement text"` or `pnpm submit --file requirements.txt`
   - **GitHub issue:** open an issue with the **Story** template (adds the `story` label) on the target
     repo. The watcher polls every 3 minutes.

   Other prompt commands: `/status`, `/queue`, `/resume`, `/quit` (finishes the current job first).

If a job fails, nothing is pushed by the final step, Factory Floor shows `blocked`, and the queue pauses
until you type `/resume`. For a single scripted run use
`node scripts/run-factory.mjs --repo <target> --requirement "<text>"`.

Do not type into the target repository during a run. See [INSTRUCTION.md](INSTRUCTION.md) for more detail.

## Outputs

In the target repository, under git-ignored `factory-logs/`: `state.json`, `decisions.log`, `inbox.json`,
`processed.json`, per-run logs and Archon transcripts. Committed to the target: `FACTORY.md` (job
summary), `openspec/changes/job/spec.md`, the tests and the code, all as the factory identity.

## Quality gates

`scripts/gate.mjs` provides `baseline`, `task`, `final` and `test-integrity`. `test-integrity` fails a run
that modifies, deletes or renames locked tests or specs, or adds `.skip` / `.only`. `final` (fresh clone,
baseline, then Playwright) has not been run yet.

## Repository checks and CI

```powershell
pnpm check    # lint + forbidden-name scan
```

CI (`.github/workflows/ci.yml`) runs install, lint, a gitleaks secret scan and the forbidden-name check.
The check reads the list from a `FORBIDDEN_NAMES` repository secret and fails if it is not set, so add
that secret in any fork. The factory never writes the company or client name into code, comments,
prompts, config, commit messages or URLs.

## Folder map

| Path | Purpose |
| ---- | ------- |
| `gateway/` | LiteLLM gateway config (aliases: planner, coder, reviewer, fast) |
| `workflows/` | The pipeline definition (`factory.yaml`); the runner copies it to `.archon/workflows/` in the target |
| `scripts/` | Factory, runner, submit, gates, stage marker, finisher, issue watcher, reporter, lint and checks (Node), plus `start-gateway.ps1` |
| `profiles/` | `example.env` (placeholders); `local.env` is git-ignored |
| `.opencode/agents/` | Role agent definitions (installed, not used by the pipeline) |
| `docs/` | Architecture overview and one page per stage |
| `.github/` | Issue and PR templates, CI, Dependabot |
| `FACTORY.md.template` | Template for the per-job summary |

## Known limitations

- The workflow assumes a plain Node project (`node --test`, `tests/`). A TypeScript or pnpm project needs
  project-aware commands.
- No retry loop: a failed verify stops the job.
- Read-only reviewer and locked tests are enforced by prompt text and the `test-integrity` gate, not by permissions.
- The factory pushes directly to `main` (or `FACTORY_PUSH_REF`); there is no pull-request mode.
- `gate.mjs final`, the `stage_change` and `human_intervention` events against the live endpoint, and
  `archon serve` are untested.
- If a runner is killed mid-run, Archon keeps that run as `running` and queues the next one behind it.
  Clear it with `archon workflow abandon <run-id>`.
- The private package registry (`.npmrc`) is deferred to the next phase.

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).
