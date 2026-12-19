# dotgen: TypeScript CLI (bun, published as @davidjortizrivera/dotgen) that generates every project's environment files and typed declarations from one global config, and gives AI agents a safe way to read and change env variables.

## Commands

- `bun install`
- `bun run typecheck`: `tsc --noEmit` (never call `tsc` directly).
- `bun run test`: Vitest; one file with `bun run test tests/agent.test.ts`.
- `bun run build`: emits `dist/`.
- Releases are tag-driven (`v*` runs `.github/workflows/publish.yml`); a push to `main` only runs CI.

## Notes

- Code style: `~/Projects/orc/docs/style/typescript.md`.
- Tests use temp dirs and `DOTGEN_CONFIG_DIR`; never touch `~/.config/dotgen`.
- Secrets never reach stdout/stderr of any command: `tests/agent.test.ts` guards it. Keep `src/secrets.ts` as the one place that decides what is secret.
- `skills/dotgen/SKILL.md` ships in the package and is what `dotgen skill install` copies.
