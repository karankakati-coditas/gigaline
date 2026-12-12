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

## 3. Start a job

Either:

- open a GitHub issue using the **Story** template (title, story, acceptance criteria).
  Start the watcher with `node scripts/issue-watcher.mjs`; it polls every 3 minutes and
  appends new issues to `factory-logs/inbox.json`; or
- write a one-paragraph requirement and start the workflow:
  `archon workflow run workflows/factory.yaml` from the target repository.

## 4. Follow the stages

Each stage writes to `factory-logs/` (prompts, logs, decisions, screenshots) and updates
`factory-logs/state.json`. Start the reporter with `node scripts/report.mjs serve` to send
heartbeats to Factory Floor. See [docs/](docs/) for one page per stage.

## 5. Finish

The `ship` stage pushes to `main`, writes `FACTORY.md` from `FACTORY.md.template` and
sends `done`. Nobody should type into the target repository during a run.
