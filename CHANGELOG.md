# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `pnpm factory`: a long-running factory with a prompt, a `pnpm submit` command for another terminal, and GitHub issues pulled by label. Preflight checks, a clean-tree guard, stale-run cleanup, pause on failure, configurable push branch (`FACTORY_PUSH_REF`).

### Changed

- The model gateway now runs from the official LiteLLM Docker image (ships a working Prisma setup), with optional Postgres for per-model usage.

## [0.1.0] - 2026-12-12

### Added

- Initial GigaLine skeleton: model gateway config, agent roles, pipeline workflow,
  gate scripts, issue watcher, Factory Floor reporter, docs and CI.
