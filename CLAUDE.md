# dotgen: TypeScript CLI (bun, published as @davidjortizrivera/dotgen) that generates every project's environment files and typed declarations from one global config, and gives AI agents a safe way to read and change env variables.

## Commands

- `bun install`
- `bun run typecheck`: `tsc --noEmit` (never call `tsc` directly).
- `bun run test`: Vitest; one file with `bun run test tests/agent.test.ts`.
- `bun run build`: emits `dist/`.
- Releases are tag-driven (`v*` runs `.github/workflows/publish.yml`); a push to `main` only runs CI.

## Notes

- Shared terms: `GLOSSARY.md`; use its names in code, docs and CLI help.

- Code style: `~/Projects/orc/docs/style/typescript.md`.
- Tests use temp dirs and `DOTGEN_CONFIG_DIR`; never touch `~/.config/dotgen`.
- Secrets never reach stdout/stderr of any command: `tests/agent.test.ts` guards it. Keep `src/secrets.ts` as the one place that decides what is secret.
- Vault code lives in `src/vault/`. Tests never touch the real keychain: vitest sets `DOTGEN_VAULT=file`, command tests inject a fake store, and the one real-keychain test uses a throwaway keychain (unlocked, `set-keychain-settings` so it never auto-locks, path passed to every command). Never create a keychain without those settings: a locked one pops a GUI password dialog.
- The helper (`helper/dotgen-auth.swift`) also does the opt-in `keychainAccess: "helper"` keychain access. Its tests (`tests/helperStore.test.ts`) use a throwaway keychain and `--no-prompt`, so they never show a macOS dialog; never read an item stored by `security` through the helper outside that mode (it would prompt). vitest points `DOTGEN_CONFIG_DIR` at a temp folder by default.
- `bun run build:helper` (macOS only) builds the Touch ID helper into `helper/bin/`, which is gitignored and shipped by the publish workflow.
- `skills/dotgen/SKILL.md` ships in the package and is what `dotgen skill install` copies.
