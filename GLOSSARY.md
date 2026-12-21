# dotgen

dotgen keeps every project's environment variables in one global **Config** and generates each project's environment files and typed declarations from it, with a local **Vault** for secrets and commands that are safe for AI agents.

## Language

### Config and structure

**Config**:
The single TypeScript file (`config.ts`) that holds every **Project**, the **Shared** values and the global settings, validated on every load.
_Avoid_: settings file, global config file

**Project**:
One application listed in the **Config**, with a folder, a **Seed** and its **Targets**.
_Avoid_: app, repo

**Target**:
One part of a **Project** (for example backend or frontend) that gets its own environment file, declarations and **Loader**.
_Avoid_: package, app, component, service

**Env**:
A named environment such as development or production; each **Project** holds its values per **Env**.
_Avoid_: environment name, stage, mode

**Loader**:
The runtime a **Target**'s environment file is written for (bun, vite or node), which decides how values are escaped and which are exposed.
_Avoid_: runtime, bundler

**Variable**:
One named setting of a **Target**, written as a nested key in the **Config** and generated as an uppercase name.
_Avoid_: env var, key

**Field**:
A dotted path such as `backend.database.name`, used in the **Unique**, **Secret List** and **Local** lists.
_Avoid_: key, path

**Shared**:
The values every **Project** receives per **Env** and **Target**, which a **Project** can override.
_Avoid_: shared layer, global values, defaults

**Unique**:
The list of **Fields** whose value cannot repeat across **Projects** within an **Env**.
_Avoid_: unique list, conflicts list

**Local**:
The list of **Fields** that **Share** will not offer to move into **Shared**.
_Avoid_: private fields

**Derive**:
A function on a **Project** that computes **Variables** from its **Ports** and values.
_Avoid_: computed values

### Ports

**Seed**:
The base port of a **Project**; each **Target** gets the seed plus its **Port Offset**.
_Avoid_: base port

**Port Offset**:
The number added to a **Project**'s **Seed** for a **Target** (backend 1, frontend 2 by default).
_Avoid_: port delta

**Port**:
The number a **Target** listens on, from the **Seed** plus offset or set explicitly; dotgen refuses two equal ones.
_Avoid_: port number

### Commands

**Generate**:
Writing a **Target**'s environment file, declarations and optional **Accessor** from the **Config** for one **Env**.
_Avoid_: build, export, sync

**Import**:
Reading existing dotenv files into the **Config**, editing only the lines it needs.
_Avoid_: migrate (that is **Migrate**)

**Share**:
Moving values repeated across **Projects** into **Shared**.
_Avoid_: dedupe, hoist

**Run**:
Starting a command with a **Target**'s **Variables**, **Secrets** included, in its process environment and writing no file.
_Avoid_: exec, launch

**Check**:
Validating the **Config** and generated files without writing anything, reporting issues with a code and severity.
_Avoid_: lint, validate, doctor

**Stale**:
A generated file whose content differs from what **Generate** would write now.
_Avoid_: outdated, drifted

**Skill**:
The instructions file shipped in the package that teaches an AI agent to use dotgen instead of opening dotenv files.
_Avoid_: agent guide, prompt

### Generated files

**Env File**:
The generated per-**Env** dotenv file of a **Target**, private to its owner and gitignored.
_Avoid_: dotenv file

**Declarations**:
The generated `env.d.ts` that types a **Target**'s **Variables** and is committed.
_Avoid_: types file

**Accessor**:
The optional generated `env.ts` that exposes **Variables** with their real types (a number is a number).
_Avoid_: typed env, env module

### Secrets and the vault

**Secret**:
A **Variable** whose name matches a sensitive pattern, whose value is a URL with credentials, or whose **Field** is in the **Secret List**.
_Avoid_: password, credential, sensitive value

**Secret List**:
The **Config** list of **Fields** that are **Secrets** even when their name doesn't say so.
_Avoid_: secret fields

**Secret Reference**:
The `secret("key")` value in the **Config** that stands for a **Secret** stored in the **Vault**.
_Avoid_: secret pointer, placeholder

**Vault Key**:
The identifier of a **Secret** in the **Vault**, shaped `<project>/<env>/<target>/<NAME>` (or `shared/...`).
_Avoid_: account, item name

**Vault**:
The local, single-user place that stores **Secrets** outside the **Config**, backed by the operating system's secure store.
_Avoid_: keystore, secret manager

**Store**:
The **Vault**'s concrete implementation for one operating system: keychain on macOS, libsecret on Linux, or a file for tests.
_Avoid_: backend (a **Target** is often named backend), keychain (only one **Store**)

**Migrate**:
Moving plain-text **Secrets** out of the **Config** into the **Vault** and replacing them with **Secret References**.
_Avoid_: import, move to vault

**Keychain Access**:
The macOS setting choosing whether dotgen reaches the keychain through `security` or through the **Helper**.
_Avoid_: helper mode, access mode

**Helper**:
dotgen's signed Swift binary that asks for **Touch ID** and, in helper **Keychain Access**, creates and reads keychain items itself.
_Avoid_: auth helper, native helper

**Touch ID Gate**:
The requirement that a person authenticates with Touch ID (or the Mac password) before any **Secret** is read.
_Avoid_: biometric lock, auth prompt

**Touch ID Cache**:
The short period during which one authentication in a terminal covers further reads in that same terminal.
_Avoid_: session, token

**Read Log**:
The append-only file recording each **Secret** read (time, key, command, folder, parent process, whether Touch ID was used), never the value.
_Avoid_: audit log, access log

### Agents

**Agent-Safe**:
The property that no command, flag or error message prints a **Secret**, so an agent can change the **Config** without seeing one.
_Avoid_: redacted, sanitized

**Reveal**:
Printing a non-secret **Variable**'s value with `get --reveal`, refused for a **Secret**.
_Avoid_: show, dump

**Hash**:
The short sha256 `get` shows for a non-secret **Variable** so values can be compared without seeing them.
_Avoid_: checksum, fingerprint
