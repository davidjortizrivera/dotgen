# dotgen

[![CI](https://github.com/davidjortizrivera/dotgen/actions/workflows/ci.yml/badge.svg)](https://github.com/davidjortizrivera/dotgen/actions/workflows/ci.yml)
![node](https://img.shields.io/badge/node-%E2%89%A522.18-brightgreen?logo=nodedotjs&logoColor=white)
[![npm](https://img.shields.io/npm/v/@davidjortizrivera/dotgen)](https://www.npmjs.com/package/@davidjortizrivera/dotgen)
![license](https://img.shields.io/badge/license-MIT-blue)

I work on a handful of projects at once, and every one of them has its own pile of `.env` files. Most of the values are the same everywhere (the dev database server, the same URLs), so I kept copying them around, and every time something changed I had to remember every repo that had a copy.

dotgen fixes that for me. I keep a single config file on my machine, and dotgen writes each project's `.env` files from it, along with TypeScript types that always match.

```sh
cd ~/Projects/myapp
dotgen development
```

For each part of the project (`apps/backend`, `apps/frontend`, …) that gives you:

- `.env.development` with the values (gitignored, only readable by you)
- `env.d.ts` with the types, which you commit
- optionally `env.ts`, so you can write `env.database.port` and get a real number back instead of a string

Your projects don't depend on dotgen at all. Bun and Vite keep reading their `.env` files like they always did, so if you stop using it, nothing breaks.

## Why I built it

A few things kept biting me:

- **Ports.** Every new Vite project wants port `5173`. When two are running, Vite quietly picks another port, and then the OAuth redirect stops working and I spend ten minutes figuring out why. dotgen gives each project its own ports and complains if two projects ever collide.
- **A password that lost characters.** Bun expands `$` inside `.env` values, even inside double quotes. I had a 12-character database password with a `$` in it, and the app was getting 8 characters. All I saw was "Login failed". dotgen escapes values the way each loader (Bun, Vite, Node) expects, and refuses values it can't write safely instead of silently mangling them.
- **Types that drift.** I was keeping `vite-env.d.ts` up to date by hand and it was never quite right. Now the types come from the same place as the values.

## What it does

- **Ports:** give a project a seed and it gets its ports from it (backend = seed + 1, frontend = seed + 2). `dotgen ports` shows the whole table.
- **Shared values:** put common values in `shared` once; projects can override them, and a `derive` function can build values like URLs from the ports.
- **Import what you already have:** `dotgen import` reads your existing `.env` files into the config. It only touches the lines it needs, so your comments and formatting stay put.
- **Spot duplicates:** `dotgen share` finds values repeated across projects and offers to move them into `shared`.
- **Secrets stay out of your terminal:** anything that looks like a password, secret, token, or key is shown only by its length (`set (12 chars)`), which is still enough to notice a truncated value.
- **Careful writes:** it won't overwrite a `.env` file it didn't create unless you pass `--force`, and it warns you if a generated file isn't gitignored.

## Install

dotgen runs on Bun or on Node 22.18+, which runs `.ts` files natively.

```sh
npm install -g @davidjortizrivera/dotgen
# or
bun add -g @davidjortizrivera/dotgen
```

The command is `dotgen`.

## Usage

```sh
dotgen init                                    # create ~/.config/dotgen/config.ts
cd ~/Projects/myapp
dotgen import apps/backend/.env.development    # add the project, target, and values to the config
dotgen development                             # generate .env, env.d.ts, and env.ts
```

| Command | What it does |
|---|---|
| `dotgen init` | Creates an example config (`chmod 600`). |
| `dotgen edit` | Opens the config in `$EDITOR`. |
| `dotgen <env>` | Generates the project in the current folder. |
| `dotgen <project> <env>` | Generates that project. |
| `dotgen all <env>` | Generates that environment for every project. |
| `dotgen check [project]` | Validates everything without writing: schema, names, conflicts, paths, stale generated files, and variables missing in some environments. Exits non-zero on errors. |
| `dotgen list [project]` | Projects, targets, environments, variables (never values), and ports. |
| `dotgen get <project> <target> <NAME>` | One variable's metadata: type, length, source, and a short hash for non-secrets. `--reveal` prints non-secret values. |
| `dotgen set <project> <target> <NAME> <value>` | Sets a non-secret value in the config. `--secret` asks for the value at the terminal. |
| `dotgen run [--env] [--target] -- <command>` | Runs a command with the target's variables (secrets included) in its environment; writes no file. |
| `dotgen vault status \| migrate \| log` | The local vault: where secrets live, move plain-text ones in, and who read them. See [Local vault](#local-vault). |
| `dotgen skill install` | Installs the AI-agent skill into `~/.claude/skills/dotgen`. |
| `dotgen ports` | Shows the port table and flags collisions. |
| `dotgen ports <project> <seed>` | Sets a project's port seed, and fails without writing if it collides. |
| `dotgen share` | Moves values repeated across projects into `shared`. |
| `dotgen import <file \| folder> [env]` | Imports existing `.env` files into the config. |

Flags: `--json` (on `check`, `list`, `get`, `set`), `--env <env>` (default `development`, on `get` and `set`), `--dry-run` shows what would be written, `--force` allows overwriting files dotgen didn't generate, and `-v` shows values (secrets only by length).

## Using dotgen from AI agents

An agent that reads `.env` files sees every secret, and one that writes them skips the types and the port checks. With dotgen it never has to open them: `.env*` stays blocked, and the agent works through commands that can't reveal a secret.

```sh
dotgen skill install                         # copy the skill to ~/.claude/skills/dotgen (--print to just show it)
dotgen list myapp --json                     # targets, variables, types, secret or not, source, ports
dotgen check --json                          # what's missing or wrong; exit 1 on errors
dotgen get myapp backend DATABASE_PORT --json            # type, length, short sha256, never the value
dotgen get myapp backend DATABASE_PORT --reveal          # the value, non-secrets only
dotgen set myapp backend DATABASE_PORT 1500              # edits config.ts surgically
dotgen set --secret myapp backend DATABASE_PASSWORD      # prompts, hidden: only a person at a terminal can type it
```

**What counts as a secret.** A variable is secret when its name contains `PASS`, `PWD`, `SECRET`, `TOKEN`, `KEY`, `CREDENTIAL`, `PRIVATE`, `DSN` or `CONNECTION`, when its value is a URL with credentials (`smtp://user:password@host`), or when its field is in the config's `secret` list (`secret: ["backend.database.user"]`; a prefix covers everything below it). `dotgen set --secret` adds the field to that list when the name doesn't already say so.

**What agents can't do.**

- No command, flag, or environment variable prints a secret: `get --reveal` fails on one, and `list`, `get`, `check`, `set`, and every error show at most its length. As a last guard, known secret values are masked in all output of these commands, and quoted text in parse errors is dropped.
- `set` refuses a secret value as an argument. `set --secret` doesn't accept the value as an argument or from a pipe either: it prompts on the terminal (masked) and, without one, fails and tells the agent to ask the user to run it.
- `get` shows a 12-hex sha256 so values can be compared without seeing them. That is enough to confirm a guess at a weak password, so don't rely on it for low-entropy secrets.

**`--json` output.** No colors, always valid JSON, and errors are `{"error": {"code", "message"}}` with exit code 1.

| Command | Shape |
|---|---|
| `list` | `{"vault": "keychain", "projects": [{"name", "path", "seed", "ports": {"backend": 5011}, "environments": ["development"], "targets": [{"name", "dir", "loader", "variables": [{"name", "path", "secret", "stored?", "environments": {"development": {"hasValue", "type", "source"}}}]}]}]}`; `source` is `shared`, `project` or `derived`. |
| `get` | `{"project", "target", "env", "name", "present", "secret", "type", "length", "source"}` plus `"hash"` (12-hex sha256) for non-secrets only, and `"value"` with `--reveal`; a variable that isn't set is `{"present": false}`. |
| `set` | `{"project", "target", "env", "name", "secret", "type", "length", "changed", "created", "dryRun", "next"}` plus `"value"` for non-secrets; `next` is the command that regenerates the files. |
| `check` | `{"ok", "errors", "warnings", "issues": [{"code", "severity", "message", "project?", "env?", "target?", "variable?"}]}`; codes: `port_conflict`, `unique_conflict`, `path_missing`, `unsafe_value`, `stale_env`, `stale_types`, `missing_variable` (warning), `type_mismatch` (warning), `secret_missing`, `repeated_value` (warning). |

Error codes include `usage`, `config_missing`, `config_load`, `config_invalid`, `project_not_found`, `target_not_found`, `env_not_found`, `variable_not_found`, `invalid_value`, `secret_value`, `secret_variable`, `secret_argument`, `no_tty`, `vault_unavailable`, `vault_error`, `secret_missing`, `touchid_denied`, `touchid_unavailable`, `audit_failed` and `value_too_long`.

## Local vault

Secrets don't have to live as plain text in `config.ts` or in generated files. dotgen can keep them in your operating system's own secure store and put a reference in the config instead:

```ts
password: secret("myapp/development/backend/DATABASE_PASSWORD")
```

| OS | Store | How the secret travels |
|---|---|---|
| macOS | login Keychain, through the built-in `/usr/bin/security` | on stdin of `security -i`; reads use `-w` and come back on stdout. It never appears in a process list. |
| Linux | Secret Service (GNOME Keyring, KWallet) through `secret-tool` | on stdin of `secret-tool store` |
| Windows | none | no safe way to hand Credential Manager a secret without putting it in argv, so it isn't supported |

Without a store, everything works as before (plain values in the config). dotgen warns once when you set a secret and `list --json` reports `"vault": "file"`. The macOS Passwords app and iCloud sync aren't supported (they need an Apple Developer team); the store interface (`src/vault/types.ts`) is open for it.

**Keys.** Items live under the service `dotgen`, with the key as the account: `<project>/<env>/<target>/<NAME>` (or `shared/<env>/<target>/<NAME>`). A key can be anything made of letters, digits and `_ . / : -`, so two projects can share one on purpose. On macOS a value longer than about 3.5 KB is refused (`security -i` reads one line of at most 4096 bytes). Values with newlines or non-ASCII characters are stored base64-encoded (`dotgen-b64:` prefix).

```sh
dotgen set --secret myapp backend DATABASE_PASSWORD   # prompts, stores in the vault, writes the reference
dotgen vault migrate --dry-run                        # what would move (never values)
dotgen vault migrate                                  # move every plain-text secret; backup in config.ts.bak
dotgen vault status                                   # backend, Touch ID, counts, missing references
dotgen vault log --since 1d                           # who read what
```

**Migrating.** `dotgen vault migrate` moves every string secret in `shared` and in each project (by name, by the `secret` list, or by credential URL) into the store and replaces it with `secret("key")`, adding the import if needed. It is idempotent. The previous config is saved as `config.ts.bak` and **still contains the old plain values**: delete it once you've checked. It never prints values. A reference with nothing stored shows up as `secret_missing` in `dotgen check` and `vault status`.

### `dotgen run`: the secure path

```sh
cd ~/Projects/myapp/apps/backend
dotgen run -- bun dev                      # the target comes from the current folder
dotgen run --env production --target frontend -- bunx vite build
```

`dotgen run` resolves the target's variables (secrets from the vault included), starts the command with them in its environment and writes no file. Stdio, signals (INT, TERM, HUP) and the exit code are forwarded, and dotgen prints nothing itself. Use `--project` outside a project folder and `--target` when the project has several targets and you aren't inside one.

- Bun reads `process.env` first, so these values win over any dotenv file.
- Vite's `import.meta.env` gets `VITE_*` variables from the process environment (Vite lets variables that already exist at launch override dotenv files; the test suite checks this with `loadEnv`). Only `VITE_`-prefixed ones reach the browser bundle.
- Caveats: a tool that re-spawns itself with a clean environment loses them; `vite build` inlines `VITE_*` values into the output, so that output holds the secret; a tool that insists on a dotenv file still needs `dotgen <env>`, which writes the real values to a `600` file.

### Touch ID

```ts
export default defineConfig({
	touchId: true,
	touchIdCache: "10m", // optional: no second prompt in the same terminal for 10 minutes
	…
})
```

With `touchId: true`, every read of a secret (`generate`, `run`) first asks for Touch ID (or your Mac password if there is no sensor) through a small signed helper, `helper/bin/dotgen-auth` (Swift, LocalAuthentication). This is what stops an agent from running `dotgen run -- env` or regenerating files to see your secrets: a physical touch is required each time. One prompt covers a whole command. The cache is tied to the terminal (tty): a process without one, like an agent's shell, never gets or leaves a cached touch. If the helper is missing or fails, dotgen says so and reads nothing. It is only offered on macOS (elsewhere `touchId: true` fails closed).

The helper ships prebuilt (universal arm64 + x86_64, ad-hoc signed). To rebuild it: `bun run build:helper`.

**What it doesn't cover.** The gate sits in dotgen. A process with a shell can still call `security find-generic-password -s dotgen …` itself, or set `touchId: false` in `config.ts` if you let it edit that file. Block those in your agent's permissions (deny `security`, `secret-tool`, and edits to `~/.config/dotgen`); dotgen's skill already tells agents not to.

### Read log

Every secret read (`generate`, `run`, `migrate`) appends a JSON line to `~/.config/dotgen/audit.log` (`600`): time, key, command, cwd, parent process name, and whether Touch ID was used (or a cached touch). Never the value. If it can't be written, nothing is read. `dotgen vault log [--since 1d] [--json]` shows it.

### dotgen vs a cloud vault

A cloud vault (Azure Key Vault and the like) is shared, remote and permissioned by a service: right for production and teams. dotgen's vault is local to one machine and one person: nothing leaves the laptop, there's no network or service account to leak, and it fits the dev loop (`dotgen run -- bun dev`) with ports, types and per-project layering already attached. Use both: dotgen for development, the cloud vault for deployed environments.

## Config

```ts
import { defineConfig } from "@davidjortizrivera/dotgen"

export default defineConfig({
	// Fields that can't repeat across projects within an environment. Ports are always checked.
	unique: ["backend.database.name"],

	// Values every project receives, per environment and target.
	shared: {
		development: { backend: { database: { server: "db-dev.example.com", port: 1433 } } }
	},

	projects: {
		myapp: {
			path: "~/Projects/myapp",
			seed: 5010, // backend 5011, frontend 5012
			targets: {
				backend: { dir: "apps/backend", loader: "bun" },
				frontend: { dir: "apps/frontend", loader: "vite", accessor: true }
			},
			derive: (context) => {
				const { port } = context
				return {
					frontend: { vite: { backendBaseUrl: `https://localhost:${port.backend}` } }
				}
			},
			development: {
				backend: { database: { name: "MYAPP", username: "myapp", password: "abc$defgh123" } }
			}
		}
	}
})
```

Nested keys become uppercase variable names: `database.server` → `DATABASE_SERVER`, `m3.dryRun` → `M3_DRY_RUN`, `api.baseURL` → `API_BASE_URL`. In a Vite target, anything under `vite` gets the `VITE_` prefix and is exposed to the browser.

For the backend target above, `dotgen development` writes:

```sh
# Generated by dotgen from ~/.config/dotgen/config.ts (myapp / development).
DATABASE_NAME="MYAPP"
DATABASE_PASSWORD="abc\$defgh123"
DATABASE_PORT="1433"
DATABASE_SERVER="db-dev.example.com"
DATABASE_USERNAME="myapp"
```

The `$` is escaped because Bun would otherwise expand it. For a Node target it would be written as-is, since `node --env-file` doesn't expand variables.

## Development

```sh
bun install
bun run typecheck
bun run test        # Vitest
bun run build
```

The config is validated with [Zod](https://zod.dev), and `defineConfig`'s types are inferred from the same schema. `dotgen import` and `dotgen share` edit the config through [oxc-parser](https://oxc.rs) AST positions, so they change only the text they need to.

## License

MIT
