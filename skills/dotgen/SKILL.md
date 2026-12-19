---
name: dotgen
description: Read, check, and change environment variables, dotenv files, ports, and config values (database URLs, API URLs, feature flags, secrets) through the dotgen CLI instead of touching the files. Use whenever a task involves env vars, .env files, VITE_ variables, ports, or "what is X set to".
---

# dotgen

dotgen keeps every project's environment variables in one config and generates the `.env.<env>`, `env.d.ts` and `env.ts` files from it. Use it for anything about environment variables.

## Rules

- Never open, read, grep, or edit `.env*` files. They are generated and blocked for you; change the source through dotgen.
- Never print or ask for secret values. dotgen never reveals them.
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

Non-secret values can be compared without seeing them: the same `hash` means the same value. Secrets have no hash; `check` flags repeated values.

## Secrets

A variable is secret when its name matches PASS, PWD, SECRET, TOKEN, KEY, CREDENTIAL, PRIVATE, DSN or CONNECTION, when its value is a URL with credentials, or when it is in the config's `secret` list.

- `get --reveal` fails for secrets and `set` refuses them: the value never passes through you.
- To set one, ask the user to run this in their own terminal (it prompts, hidden): `dotgen set --secret <project> <target> <NAME> [--env <env>]`. Then run `dotgen check` to confirm.

## Flow

1. `dotgen list <project> --json` to find the target and variable name.
2. `dotgen set` for a non-secret change, or ask the user to run `dotgen set --secret ...`.
3. `dotgen <project> <env>` to regenerate, then `dotgen check <project> --json`; it must report `"ok": true`.
