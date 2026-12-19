# Contributing

Thanks for helping improve AutoBlog.

## Setup

```sh
nvm use                          # Node 24.19 (.nvmrc)
npm install
cp .dev.vars.example .dev.vars   # fill in at least DEEPSEEK_API_KEY, BETTER_AUTH_SECRET, ENCRYPTION_KEY
npm run db:migrate:local
npm run dev                      # http://localhost:5173
```

## Before you open a pull request

```sh
npm run typecheck   # wrangler types + route types + tsc
npm test            # all unit suites
npm run build
```

- Keep pull requests small and focused. One change per PR is easiest to review.
- Read `AGENTS.md` for the architecture and the rules every change must follow (tenant isolation, SSRF guard on outbound fetches, sanitized markdown).
- Changing `server/db/schema.ts`? Run `npm run db:generate` and commit the new migration.
- Add or update tests next to the code you change (`test/<area>/`).

## License

AutoBlog is licensed under the GNU AGPL v3.0 (see `LICENSE`). By contributing, you agree that your contributions are licensed under the same terms.

Found a security issue? Don't open a public issue. See `SECURITY.md`.
