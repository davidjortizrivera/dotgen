# dotgen

[![CI](https://github.com/davidjortizrivera/dotgen/actions/workflows/ci.yml/badge.svg)](https://github.com/davidjortizrivera/dotgen/actions/workflows/ci.yml)
![node](https://img.shields.io/badge/node-%E2%89%A522.18-brightgreen?logo=nodedotjs&logoColor=white)
[![npm](https://img.shields.io/npm/v/@davidjortizrivera/dotgen)](https://www.npmjs.com/package/@davidjortizrivera/dotgen)
![license](https://img.shields.io/badge/license-MIT-blue)

**One typed config for every project's environment. A local vault for the secrets. A safe way for AI agents to work with both.**

dotgen keeps all your environment variables in a single file on your machine and writes each project's `.env` files and TypeScript types from it. Secrets can live in your OS keychain instead of in plain text, behind Touch ID, and `dotgen run` hands them to a process without ever writing them to disk. AI agents get commands that can change config and read metadata but can never see a secret.

- **No more copy-paste.** Shared values (the dev database server, base URLs) live once; projects override what differs.
- **Ports that never collide.** Each project gets its own, and dotgen refuses a collision.
- **Types that match.** `env.d.ts` (and an optional typed `env.ts`) come from the same source as the values.
- **Secrets out of files.** macOS Keychain or Linux Secret Service, Touch ID on every read, a log of who read what.
- **Agent-safe.** No command, flag, or error message prints a secret.
- **Nothing to unlearn.** Bun, Vite, and Node keep reading their `.env` files; stop using dotgen and nothing breaks.

## 60-second quickstart

```sh
npm install -g @davidjortizrivera/dotgen        # or: bun add -g @davidjortizrivera/dotgen
dotgen init                                     # creates ~/.config/dotgen/config.ts
cd ~/Projects/myapp
dotgen import .                                 # reads your existing .env files into the config
dotgen ports myapp 5010                         # backend 5011, frontend 5012; collisions are refused
dotgen development                              # writes .env.development, env.d.ts, env.ts
dotgen vault migrate                            # (macOS/Linux) moves passwords and tokens into the keychain
dotgen run -- bun dev                           # starts your app with every value, no file written
```

For each part of the project (`apps/backend`, `apps/frontend`, …) `dotgen development` gives you:

- `.env.development` with the values (gitignored, mode `600`)
- `env.d.ts` with the types, which you commit
- optionally `env.ts`, so `env.database.port` is a number, not a string

## Why

- **Ports.** Every new Vite project wants `5173`. When two run at once, Vite quietly picks another one, the OAuth redirect stops matching, and ten minutes go by. dotgen gives each project its own ports and complains if two ever collide.
- **A password that lost characters.** Bun expands `$` inside `.env` values, even in double quotes. A 12-character password with a `$` reached the app with 8, and all anyone saw was "Login failed". dotgen escapes values the way each loader (Bun, Vite, Node) expects and refuses values it can't write safely.
- **Types that drift.** Keeping `vite-env.d.ts` current by hand never quite works. Now the types come from the same place as the values.
- **Secrets in plain text.** `.env` files end up in backups, screenshots, and AI agents' context. With the vault they don't exist at all.

## Install

dotgen runs on Bun or on Node 22.18+.

```sh
npm install -g @davidjortizrivera/dotgen
# or
bun add -g @davidjortizrivera/dotgen
```

`dotgen --help` lists every command, `dotgen help <command>` shows details and examples, and `dotgen completion zsh|bash|fish` prints a shell completion script.

## Commands

| Command | What it does |
|---|---|
| `dotgen init` | Creates an example config (`chmod 600`). |
| `dotgen edit` | Opens the config in `$EDITOR`. |
| `dotgen <env>` | Generates the project in the current folder. |
| `dotgen <project> <env>` | Generates that project. |
| `dotgen all <env>` | Generates that environment for every project. |
| `dotgen run [--env] [--project] [--target] -- <command>` | Runs a command with the target's variables (secrets included) in its environment; writes no file. |
| `dotgen check [project]` | Validates everything without writing: schema, names, conflicts, paths, stale generated files, missing variables and secrets. Exits non-zero on errors. |
| `dotgen list [project]` | Projects, targets, environments, variables (never values), and ports. |
| `dotgen get <project> <target> <NAME>` | One variable's metadata: type, length, source, and a short hash for non-secrets. `--reveal` prints non-secret values. |
| `dotgen set <project> <target> <NAME> <value>` | Sets a non-secret value. `--secret` asks for the value at the terminal and stores it in the vault. |
| `dotgen vault status \| migrate \| access \| log` | The local vault. See [Local vault](#local-vault). |
| `dotgen skill install` | Installs the AI-agent skill into `~/.claude/skills/dotgen`. |
| `dotgen ports` / `dotgen ports <project> <seed>` | Shows the port table and flags collisions / sets a project's seed. |
| `dotgen share` | Moves values repeated across projects into `shared`. |
| `dotgen import <file \| folder> [env]` | Imports existing `.env` files into the config. |
| `dotgen completion <shell>` | Prints a completion script for zsh, bash or fish. |

Common flags: `--json` (machine-readable output, errors included), `--env <env>` (default `development`), `--dry-run` (show, don't write), `--force` (overwrite files dotgen didn't generate), `-v` (show values; secrets only by length), `--version`, `--help`. Colors only appear at a terminal and `NO_COLOR` turns them off.

### Ports

Give a project a seed and each target gets `seed + offset` (backend +1, frontend +2 by default, configurable with `portOffsets`). Set explicit ports where you need to. `dotgen ports` shows the table; `dotgen ports myapp 5010` sets a seed and fails without writing if anything collides. `derive` functions in the config can build values like URLs from the ports.

### Shared values and imports

Put common values in `shared`; projects override them. `dotgen import` reads existing `.env` files into the config editing only the lines it needs, so comments and formatting stay. `dotgen share` finds values repeated across projects and offers to move them into `shared`.

## Local vault

Secrets don't have to live as plain text in `config.ts` or in generated files. dotgen keeps them in your operating system's own secure store and puts a reference in the config:

```ts
password: secret("myapp/development/backend/DATABASE_PASSWORD")
```

| OS | Store | How the secret travels |
|---|---|---|
| macOS | login Keychain | on stdin, never in a process list (through `/usr/bin/security -i`, or through dotgen's helper) |
| Linux | Secret Service (GNOME Keyring, KWallet) via `secret-tool` | on stdin of `secret-tool store` |
| Windows | none | no safe way to give Credential Manager a secret without putting it in argv, so it isn't supported |

Without a store everything works as before (plain values in the config), with a warning.

```sh
dotgen set --secret myapp backend DATABASE_PASSWORD   # prompts, stores in the vault, writes the reference
dotgen vault migrate --dry-run                        # what would move (never values)
dotgen vault migrate                                  # moves every plain-text secret; backup in config.ts.bak
dotgen vault status                                   # store, access mode, Touch ID, counts, missing references
dotgen vault log --since 1d                           # who read what
```

**Keys.** Items live under the service `dotgen` with the key as the account: `<project>/<env>/<target>/<NAME>` (or `shared/<env>/<target>/<NAME>`). A key is letters, digits and `_ . / : -`, with no `..` part. With `security`, a value over about 3.5 KB is refused (one `security -i` line is at most 4096 bytes); values with newlines or non-ASCII characters are stored base64-encoded.

**Migrating.** `dotgen vault migrate` moves every string secret in `shared` and in each project (by name, by the `secret` list, or by credential URL) into the store and replaces it with `secret("key")`. It is idempotent and never prints values. The previous config is saved as `config.ts.bak` and **still contains the old plain values**: delete it once you've checked. A reference with nothing stored shows up as `secret_missing` in `dotgen check` and `vault status`.

### `dotgen run`: the secure path

```sh
cd ~/Projects/myapp/apps/backend
dotgen run -- bun dev                      # the target comes from the current folder
dotgen run --env production --target frontend -- bunx vite build
```

`dotgen run` resolves the target's variables (secrets included), starts the command with them in its environment, and writes no file. Stdio and the exit code are forwarded; so are `SIGTERM` and `SIGHUP`, and `SIGINT` when there's no terminal (at a terminal Ctrl-C already reaches the command, so forwarding it again would interrupt it twice). A command that doesn't exist exits `127`, one that can't be executed `126`. dotgen prints nothing itself. Use `--project` outside a project folder and `--target` when the project has several targets and you aren't inside one.

- Bun reads `process.env` first, so these values win over any dotenv file.
- Vite lets variables that already exist at launch override dotenv files (the test suite checks this with `loadEnv`). Only `VITE_`-prefixed ones reach the browser bundle.
- Caveats: a tool that re-spawns itself with a clean environment loses them; `vite build` inlines `VITE_*` values into the output, so that output holds the secret; anything running as you can read a process's environment, so run only what you trust; a tool that insists on a dotenv file still needs `dotgen <env>`, which writes the real values to a `600` file.

### Touch ID

```ts
export default defineConfig({
	touchId: true,
	touchIdCache: "10m", // optional: no second prompt in the same terminal for 10 minutes
	…
})
```

With `touchId: true`, every read of a secret (`generate`, `run`) first asks for Touch ID (or your Mac password if there's no sensor). This is what stops an agent from running `dotgen run -- env` to see your secrets: a physical touch is required each time. One prompt covers a whole command. The cache belongs to a terminal: it needs a TTY on stdin, so a process with piped stdio, like an agent's shell, never gets or leaves a cached touch. If the helper is missing or fails, dotgen says so and reads nothing. Touch ID is offered on macOS only (elsewhere `touchId: true` fails closed).

The helper, `helper/bin/dotgen-auth` (Swift, LocalAuthentication, Security), ships prebuilt (universal arm64 + x86_64, ad-hoc signed). Rebuild it with `bun run build:helper`.

### Helper keychain access (opt-in, macOS)

By default dotgen reaches the Keychain through `/usr/bin/security`, which any process you run can also call: `security find-generic-password -s dotgen -a <key> -w` prints the secret. With

```ts
export default defineConfig({
	keychainAccess: "helper",
	…
})
```

the helper creates and reads the items itself, and each item's access list trusts only the helper binary. `security`, and any other app, get a macOS authorization prompt instead of the value. To switch an existing vault:

```sh
dotgen vault access helper --dry-run   # what would move
dotgen vault access helper             # re-creates every item locked to the helper, sets keychainAccess
dotgen vault access security           # and back
```

How it behaves:

- Touch ID moves into the helper: it asks once per command for the whole batch, and items stored while `touchId` is on carry that requirement, so even a direct call to the helper asks. (`touchIdCache` doesn't apply in this mode.)
- The helper is ad-hoc signed, so every new build is a new identity to macOS: after upgrading dotgen, macOS asks once per item to let the new helper read it. Choose **Always Allow**. A Developer ID signature would avoid this; dotgen doesn't have one.
- Fail closed: with `keychainAccess: "helper"` and no helper binary, dotgen stops instead of falling back to `security`.
- Values aren't limited to 3.5 KB in this mode; moving back to `security` leaves longer ones with the helper and says so.
- `dotgen vault status` counts items that something else can still read without a prompt.
- It's a speed bump against processes that don't know about it, not a wall: anything that can execute the helper binary as you can ask it for a secret (Touch ID still applies). It does close the one-line `security … -w` read.

### Read log

Every secret read (`generate`, `run`, `migrate`, `vault access`) appends a JSON line to `~/.config/dotgen/audit.log` (`600`, refuses a symlink): time, key, command, folder, parent process name, and whether Touch ID was used. Never the value. If it can't be written, nothing is read. `dotgen vault log [--since 1d] [--json]` shows it. It's a record for you, not tamper-proof: a process running as you could edit it.

### dotgen vs a cloud vault

A cloud vault (Azure Key Vault and the like) is shared, remote, and permissioned by a service: right for production and teams. dotgen's vault is local to one machine and one person: nothing leaves the laptop, there's no network or service account to leak, and it fits the dev loop (`dotgen run -- bun dev`) with ports, types, and per-project layering already attached. Use both: dotgen for development, the cloud vault for deployed environments.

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
dotgen run -- bun test                                   # runs with the variables; Touch ID gates the secrets
```

**What counts as a secret.** A variable is secret when its name contains `PASS`, `PWD`, `SECRET`, `TOKEN`, `KEY`, `CREDENTIAL`, `PRIVATE`, `DSN` or `CONNECTION`, when its value is a URL with credentials (`smtp://user:password@host`), or when its field is in the config's `secret` list (`secret: ["backend.database.user"]`; a prefix covers everything below it). `dotgen set --secret` adds the field to that list when the name doesn't already say so.

**What agents can't do.**

- No command, flag, or environment variable prints a secret: `get --reveal` fails on one, and `list`, `get`, `check`, `set`, and every error show at most its length. As a last guard, known secret values are masked in all output of these commands, and quoted text in parse errors is dropped.
- `set` refuses a secret value as an argument. `set --secret` doesn't accept it as an argument or from a pipe either: it prompts on the terminal (masked) and, without one, fails and tells the agent to ask the user to run it.
- `get` shows a 12-hex sha256 so values can be compared without seeing them. That is enough to confirm a guess at a weak password, so don't rely on it for low-entropy secrets.

**`--json` output.** No colors, always valid JSON, and errors are `{"error": {"code", "message"}}` with exit code 1.

| Command | Shape |
|---|---|
| `list` | `{"vault": "keychain", "projects": [{"name", "path", "seed", "ports": {"backend": 5011}, "environments": ["development"], "targets": [{"name", "dir", "loader", "variables": [{"name", "path", "secret", "stored?", "environments": {"development": {"hasValue", "type", "source"}}}]}]}]}`; `source` is `shared`, `project` or `derived`. |
| `get` | `{"project", "target", "env", "name", "present", "secret", "type", "length", "source"}` plus `"hash"` (12-hex sha256) for non-secrets only, and `"value"` with `--reveal`; a variable that isn't set is `{"present": false}`. |
| `set` | `{"project", "target", "env", "name", "secret", "type", "length", "changed", "created", "dryRun", "next"}` plus `"value"` for non-secrets; `next` is the command that regenerates the files. |
| `check` | `{"ok", "errors", "warnings", "issues": [{"code", "severity", "message", "project?", "env?", "target?", "variable?"}]}`; codes: `port_conflict`, `unique_conflict`, `path_missing`, `unsafe_value`, `stale_env`, `stale_types`, `missing_variable` (warning), `type_mismatch` (warning), `secret_missing`, `repeated_value` (warning). |
| `vault status` | `{"vault", "access", "exposed", "touchId", "touchIdCache", "helper", "secrets", "references", "missing", "plain", "backup"}` |
| `vault access` | `{"access", "dryRun", "moved", "skipped", "tooLong", "configChanged"}` |

Error codes include `usage`, `config_missing`, `config_load`, `config_invalid`, `project_not_found`, `target_not_found`, `env_not_found`, `variable_not_found`, `invalid_value`, `secret_value`, `secret_variable`, `secret_argument`, `no_tty`, `vault_unavailable`, `vault_error`, `vault_access_denied`, `secret_missing`, `touchid_denied`, `touchid_unavailable`, `audit_failed`, `value_too_long` and `command_failed`.

## Comparison

| | dotgen | `.env` files by hand | dotenv-vault / cloud secret managers | direnv |
|---|---|---|---|---|
| One config for all projects, shared values | yes | no | partly | no |
| Port allocation and collision check | yes | no | no | no |
| Generated TypeScript types | yes | no | no | no |
| Secrets outside plain-text files | yes (OS keychain) | no | yes (remote) | no |
| Touch ID per read, read log | yes | no | service-side | no |
| Safe for AI agents | yes | no | partly | no |
| Needs a network or an account | no | no | yes | no |
| Good for production and teams | no, it's local | no | yes | no |

## Limitations

- **Local and single-user.** No sync between machines, no team sharing, no rotation. Use a cloud vault for deployed environments.
- **The gate is dotgen's.** Touch ID and the read log protect the paths that go through dotgen. By default a process with a shell can call `security find-generic-password -s dotgen -a <key> -w` itself, or set `touchId: false` in `config.ts` if you let it edit that file. Turn on `keychainAccess: "helper"` to close the `security` read, and block `security`, `secret-tool`, and edits to `~/.config/dotgen` in your agent's permissions (the skill already tells agents not to). Anything that can run the helper or edit your config as you is not stopped.
- **The Touch ID cache and the read log are plain files** owned by you: a process running as you can forge or erase them. dotgen refuses symlinks there and writes the cache atomically, but that is hygiene, not a boundary.
- **No data-protection keychain.** Hardware-bound items (a Secure Enclave access control, iCloud Keychain, the Passwords app) need an Apple Developer ID and entitlements dotgen doesn't have. The helper is ad-hoc signed, so macOS re-asks once per item after each helper update.
- **Windows has no vault.** Credential Manager can't be fed a secret without exposing it in argv. Everything else works.
- **Linux:** Secret Service needs a running keyring with D-Bus. In a headless session `dotgen vault` reports the failure and nothing is read.
- **`dotgen run` hands values to a process's environment.** Anything running as you can read it, and a build that inlines `VITE_*` values bakes the secret into its output.
- **`.bak` after `migrate`** keeps the previous plain-text config until you delete it.

## FAQ

**Do my projects depend on dotgen?** No. They read ordinary `.env` files (or `dotgen run` sets the same variables in the process). Remove dotgen and the generated files keep working.

**Where is the config?** `~/.config/dotgen/config.ts` (or `$XDG_CONFIG_HOME/dotgen`, or `$DOTGEN_CONFIG_DIR`). It's TypeScript, validated with Zod on every load. `dotgen edit` opens it.

**dotgen refused to write a file.** It won't overwrite a `.env` it didn't create unless you pass `--force`, and it warns when a generated file isn't gitignored.

**macOS keeps asking me to allow dotgen.** That's `keychainAccess: "helper"` after an update: the helper is ad-hoc signed, so macOS treats each build as a new app. Choose **Always Allow**. If you'd rather not, `dotgen vault access security` goes back to the default.

**Can the Passwords app or iCloud Keychain hold the secrets?** Not today; see Limitations. The store interface (`src/vault/types.ts`) is open for it.

**How do I see who read a secret?** `dotgen vault log --since 1d`.

**Is `dotgen get` safe to give to an agent?** Yes: it shows type, length, source, and a short hash for non-secrets. For a secret it never shows a hash or a value.

**A secret contains a newline or non-ASCII characters.** It's stored base64-encoded and restored exactly.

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
