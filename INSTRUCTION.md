# Running the factory

## 1. Configure

Copy `profiles/example.env` to `profiles/local.env` and set `MODEL_BASE`, `MODEL_ID`,
`MODEL_KEY` and a random `LITELLM_MASTER_KEY`. For reporting, also set `FACTORY_URL`,
`FACTORY_TOKEN` and `TEAM_ID`. This file is git-ignored; never commit it.

## 2. Start the gateway (Docker)

```sh
pnpm gateway
curl http://localhost:4000/health/liveliness
```

The gateway runs from the official LiteLLM Docker image. If `DATABASE_URL` is set in `profiles/local.env`
(for example `postgresql://postgres:<password>@localhost:5433/litellm` for a local Postgres container),
per-model token usage is stored there and shown at `http://localhost:4000/ui`; `localhost` is rewritten to
`host.docker.internal` for the container. Without it the gateway still works, with no usage history.

The four aliases (`planner`, `coder`, `reviewer`, `fast`) all point at the model in
`MODEL_ID`. Switch one by editing its `model:` line in `gateway/config.yaml`, or change
`MODEL_ID` in `profiles/local.env` to switch all of them.

## 3. Start the factory

Set `TARGET_REPO` (path of the cloned target repository) in `profiles/local.env`, then:

```sh
pnpm factory
```

It checks the target repo (must be clean), the model gateway and GitHub login, clears stale records
from an earlier crashed run, starts the reporter and the issue watcher, and shows a prompt.
Flags override `local.env`: `--repo <path>`, `--label story`, `--push-branch main`.

## 4. Give it requirements

Jobs run one at a time, in arrival order. Three ways in:

- **At the prompt:** type a requirement and press Enter. `/file <path>` reads a requirements text
  file; `/paste` takes several lines (end with a line containing only a dot).
- **From another terminal:** `pnpm submit "requirement text"` or `pnpm submit --file requirements.txt`.
- **GitHub issues:** open an issue with the **Story** template (it adds the `story` label) on the
  target repo. The watcher pulls labelled issues every 3 minutes (`ISSUE_LABEL` / `--label`).

Other prompt commands: `/status`, `/queue`, `/resume`, `/quit` (finishes the current job first).

If a job fails, nothing is pushed by the final step, Factory Floor shows `blocked`, and the queue
pauses until you type `/resume`.

## 5. Follow the stages

Each stage writes to `factory-logs/` in the target repo (prompts, logs, decisions) and updates
`factory-logs/state.json`; the reporter sends heartbeats to Factory Floor. See [docs/](docs/) for
one page per stage.

## 6. Finish

After each job the factory writes `FACTORY.md` from `FACTORY.md.template`, sends `done` and pushes to
`FACTORY_PUSH_REF` (default `main`; use a trial branch for the first runs). Nobody should type into
the target repository during a run.

`scripts/run-factory.mjs` is still available for a single scripted run.