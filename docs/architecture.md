# Architecture overview

```
GitHub issues -> issue watcher -> factory-logs/inbox.json
                                        |
                             Archon workflow (workflows/factory.yaml)
                                        |
        intake -> understand -> spec -> tdd -> implement -> review -> verify -> ship
            \________ OpenCode agents (.opencode/agents) ________/
                                        |
                              LiteLLM gateway :4000
                                        |
                       OpenAI-compatible model endpoint

scripts/gate.mjs  quality gates     scripts/report.mjs  Factory Floor reporter
```

- **Gateway**: LiteLLM exposes four aliases so models can be swapped per role.
- **Agents**: OpenCode agents, one per role. `reviewer` and `verifier` are read-only;
  `coder` cannot edit locked test or spec folders.
- **Pipeline**: Archon runs the eight stages as a workflow.
- **Gates**: `baseline`, `task`, `final` and `test-integrity` in `scripts/gate.mjs`.
- **Reporting**: `scripts/report.mjs` sends `pipeline`, `heartbeat`, `stage_change`,
  `human_intervention` and `done` events. Failures never block the pipeline.
- **Secrets**: only in `profiles/local.env`.
