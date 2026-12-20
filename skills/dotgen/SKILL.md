---
name: dotgen
description: Read, check, and change environment variables, dotenv files, ports, and config values (database URLs, API URLs, feature flags, secrets) through the dotgen CLI instead of touching the files. Use whenever a task involves env vars, .env files, VITE_ variables, ports, or "what is X set to".
---

# dotgen

dotgen keeps every project's environment variables in one config and generates the `.env.<env>`, `env.d.ts` and `env.ts` files from it. Use it for anything about environment variables.

## Rules

- Never open, read, grep, or edit `.env*` files. They are generated and blocked for you; change the source through dotgen.
- Never print or ask for secret values. dotgen never reveals them.
- To run something that needs the variables (dev server, tests, scripts), use `dotgen run -- <command>`: it puts them in the process environment and writes no dotenv file. Prefer it to generating files.
- You can't read secrets and shouldn't try: no `security`, `secret-tool`, `printenv`, or `dotgen run -- env`. If Touch ID is on (`dotgen vault status`), a person has to touch the sensor on each read, so tell the user a prompt is coming. A refused touch means stop, not retry.
- Don't run `dotgen vault access` or `dotgen vault migrate` (without `--dry-run`) yourself: they move secrets and change the config; ask the user.
- Never run `dotgen edit` or edit `~/.config/dotgen/config.ts` by hand.

## Commands

Add `--json` to any of these for a stable machine-readable shape (errors are `{"error": {"code", "message"}}` with a non-zero exit).

| Need | Command |
|---|---|
| What exists (projects, targets, environments, variable names, types, secret or not, source, ports) | `dotgen list [project] --json` |
| What is wrong (missing variables, port collisions, unsafe values, stale generated files) | `dotgen check [project] --json` |
| One variable's metadata (type, length, short sha256, source), never its value | `dotgen get <project> <target> <NAME> [--env development] --json` |
| A non-secret value (port, URL, flag) | `dotgen get ... --reveal` |
| Change a non-secret value | `dotgen set <project> <target> <NAME> <value> [--env development]` |
| Regenerate the files after a change | `dotgen <project> <env>` |
| Run a command with the variables (secrets included) | `dotgen run [--env development] [--target backend] -- <command>` |
| Where secrets live, how they're protected, which references are missing | `dotgen vault status --json` |
| Help and examples for any command | `dotgen help <command>` |
| Who read which secret, when | `dotgen vault log --since 1d --json` |

Non-secret values can be compared without seeing them: the same `hash` means the same value. Secrets have no hash; `check` flags repeated values.

## Secrets

A variable is secret when its name matches PASS, PWD, SECRET, TOKEN, KEY, CREDENTIAL, PRIVATE, DSN or CONNECTION, when its value is a URL with credentials, or when it is in the config's `secret` list.

- `get --reveal` fails for secrets and `set` refuses them: the value never passes through you.
- Secrets live in the OS vault (macOS Keychain, Linux libsecret) and the config holds `secret("key")` references; `list` and `get` show `"stored": "vault"` and never a length or hash for them. `check` reports `secret_missing` for a reference with no stored value.
- With `keychainAccess: "helper"` in the config, only dotgen's helper reads the keychain items without a macOS prompt; `security` would prompt the user, so don't try it.
- To move plain-text secrets into the vault, ask the user to run `dotgen vault migrate` (you may run `--dry-run` yourself).
- To set one, ask the user to run this in their own terminal (it prompts, hidden): `dotgen set --secret <project> <target> <NAME> [--env <env>]`. Then run `dotgen check` to confirm.

## Flow

1. `dotgen list <project> --json` to find the target and variable name.
2. `dotgen set` for a non-secret change, or ask the user to run `dotgen set --secret ...`.
3. `dotgen <project> <env>` to regenerate, then `dotgen check <project> --json`; it must report `"ok": true`.
