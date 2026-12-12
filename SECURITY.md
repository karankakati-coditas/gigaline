# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's
private vulnerability reporting ("Security" tab, then "Report a vulnerability")
on this repository. Include steps to reproduce and the affected version.
You can expect an acknowledgement within a few days.

## Secrets

- All secrets (model key, Factory Floor token, gateway key) live only in
  `profiles/local.env`, which is git-ignored.
- `profiles/example.env` contains placeholders only.
- CI runs a secret scan (gitleaks) and GitHub secret scanning with push
  protection is enabled. If a secret is ever committed, rotate it immediately.
