# Changelog

## Unreleased

- `keychainAccess: "helper"` (opt-in, macOS): the Swift helper creates and reads the keychain items itself, with an access list that trusts only the helper, so `security find-generic-password -w` and other apps get a macOS prompt. `dotgen vault access helper|security [--dry-run]` moves items between modes; `vault status` shows the mode and items still readable by `security`. Touch ID is asked by the helper once per batch and items carry the requirement. After a dotgen update macOS asks once per item (ad-hoc signature): choose Always Allow.
- `dotgen --help`, `dotgen help <command>` and `dotgen <command> --help` with usage, options and examples for every command; `dotgen --version`; `dotgen completion zsh|bash|fish`; colors only at a terminal and never with `NO_COLOR`.
- Security and robustness: `config.ts`, its backup and generated files are written atomically and private from the first byte (a symlink is replaced, never written through); the read log refuses a symlink; the Touch ID cache needs a TTY on stdin, is written atomically and ignores a symlinked or foreign file; `security` items are updated in place (no delete-then-add) and errors mask the encoded secret; `run` no longer delivers Ctrl-C twice at a terminal and exits 127 (not found) or 126 (not executable); keys can't contain `..` parts; an unknown `DOTGEN_VAULT` is an error; `dotgen edit` quotes the config path.
- Local vault: secrets move out of `config.ts` into the macOS login Keychain (via `security -i`: the secret goes on stdin, never in argv) or the Linux Secret Service (`secret-tool`, on stdin). The config holds `secret("key")` references, exported from the package. Without a store (Windows, or no `secret-tool`) everything works as before, with a warning, and `list --json` says `"vault": "file"`.
- `dotgen set --secret` now stores in the vault and writes the reference; `dotgen vault migrate [--dry-run]` moves existing plain-text secrets (config backup kept, idempotent); `dotgen vault status [--json]`; `dotgen check` reports `secret_missing`.
- `dotgen run [--env] [--project] [--target] -- <command>` runs a command with the target's variables, secrets included, in its environment, writing no file. It is the recommended secure path; generating dotenv files still works.
- Touch ID: `touchId: true` and `touchIdCache: "10m"` in the config gate every secret read behind a prebuilt universal Swift helper (`bun run build:helper`; CI builds it on macOS and the publish workflow ships it).
- Read log: every read appends a JSON line (time, key, command, cwd, parent process, Touch ID) to `~/.config/dotgen/audit.log`; `dotgen vault log [--since 1d] [--json]`.
- The agent skill prefers `dotgen run` and explains the Touch ID prompt.

- AI-agent commands, so agents never touch `.env` files: `dotgen list`, `dotgen get` (metadata, plus a short hash for non-secrets only; `--reveal` for non-secrets), `dotgen set` (non-secrets), and `dotgen set --secret` (typed hidden at the terminal, never an argument or a pipe). All have `--json` output with stable shapes and JSON errors.
- `dotgen check [project] [--json]` now also reports generated `.env` files that are out of date and variables missing in some environments, with codes and severities; it still exits non-zero only on errors.
- New `secret` list in the config for fields that are secret even when their name doesn't say so. Secrets are masked in every command's output, including `-v`, error messages, and the `unique` conflict message.
- `skills/dotgen/SKILL.md` ships in the package; `dotgen skill install [--print]` copies it to `~/.claude/skills/dotgen`.
- Parse and load errors no longer quote the source text.

## 0.1.1

- Rewrote the README.

## 0.1.0

First public release.

- `dotgen <env>`, `dotgen <project> <env>`, and `dotgen all <env>` generate `.env` files, `env.d.ts`, and an optional typed `env.ts` accessor from one global config.
- `dotgen check` validates the schema, names, unique fields, port collisions, paths, and stale typed files without writing.
- `dotgen ports` shows the port registry and sets seeds or explicit ports, refusing collisions.
- `dotgen import` reads existing `.env` files into the config, editing only the text it needs to.
- `dotgen share` moves values repeated across projects into `shared` and verifies no project's output changed unexpectedly.
- Loader-aware escaping for Bun, Vite, and Node, with secrets masked in all output.
