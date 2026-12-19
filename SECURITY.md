# Security policy

## Reporting a vulnerability

Please report security issues privately through GitHub: open the repository's **Security** tab and choose **Report a vulnerability** (GitHub private security advisories). Don't open a public issue or pull request for a vulnerability.

Include what you found, the affected version or commit, and steps to reproduce. We'll acknowledge the report, keep you updated while we work on a fix, and credit you in the advisory if you'd like.

## Supported versions

Security fixes go into the latest release on the default branch. If you self-host, keep your deployment up to date.

## Running your own server

You are responsible for your deployment's secrets (`BETTER_AUTH_SECRET`, `ENCRYPTION_KEY`, API keys) and for keeping `ADMIN_EMAILS` limited to people you trust. Never commit `.dev.vars`.
