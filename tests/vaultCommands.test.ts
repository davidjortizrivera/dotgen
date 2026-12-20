// vaultCommands.test.ts
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { main } from "../src/commands.ts"
import type { Authenticator, VaultDeps, VaultFactory } from "../src/vault/types.ts"
import { openVault } from "../src/vault/vault.ts"
import { MemoryStore } from "./support/memoryStore.ts"

const index = join(import.meta.dirname, "..", "src", "index.ts")
const password = "Sup3rS3cretPw!"
const token = "TokenValue123456"
const secrets = [password, token]

let root: string
let project: string
let configFile: string
let output: string[]
let errors: string[]
let store: MemoryStore
let now: number
let tty: string | undefined
let prompts: number
let answer: ReturnType<typeof authAnswer>

function authAnswer(status: "ok" | "denied" | "unavailable"): Authenticator {
	return () => {
		prompts++
		return { status, message: status === "unavailable" ? "no sensor" : undefined }
	}
}

function factory(overrides: Partial<VaultDeps> = {}): VaultFactory {
	return (config, command) =>
		openVault(config, command, {
			selection: { backend: "keychain", store },
			authenticate: answer,
			tty: () => tty,
			parent: () => "zsh",
			now: () => now,
			cwd: () => "/work",
			...overrides
		})
}

function writeConfig(extra = "", imports = "defineConfig, secret") {
	writeFileSync(
		configFile,
		`import { ${imports} } from ${JSON.stringify(index)}

export default defineConfig({
	${extra}
	projects: {
		myapp: {
			path: ${JSON.stringify(project)},
			ports: { backend: 3791, frontend: 5791 },
			targets: {
				backend: { dir: "apps/backend", loader: "bun" },
				frontend: { dir: "apps/frontend", loader: "vite" }
			},
			development: {
				backend: {
					database: { name: "MYAPP", password: ${JSON.stringify(password)} },
					auth: { apiToken: ${imports.includes("secret") ? 'secret("myapp/development/backend/AUTH_API_TOKEN")' : JSON.stringify(token)} }
				},
				frontend: { vite: { apiUrl: "https://localhost:3791" } }
			}
		}
	}
})
`,
		{ mode: 0o600 }
	)
}

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "dotgen-vault-"))
	project = join(root, "myapp")
	mkdirSync(join(project, "apps", "backend"), { recursive: true })
	mkdirSync(join(project, "apps", "frontend"), { recursive: true })
	spawnSync("git", ["init", "-q"], { cwd: project })
	writeFileSync(join(project, ".gitignore"), ".env.*\n")
	mkdirSync(join(root, "config"))
	configFile = join(root, "config", "config.ts")
	vi.stubEnv("DOTGEN_CONFIG_DIR", join(root, "config"))
	vi.stubEnv("HOME", join(root, "home"))
	store = new MemoryStore()
	store.data.set("myapp/development/backend/AUTH_API_TOKEN", token)
	now = Date.parse("2026-12-19T10:00:00Z")
	tty = "ttys001"
	prompts = 0
	answer = authAnswer("ok")
	writeConfig()
	output = []
	errors = []
	vi.spyOn(console, "log").mockImplementation((line: string) => void output.push(line))
	vi.spyOn(console, "error").mockImplementation((line: string) => void errors.push(line))
})

afterEach(() => {
	vi.restoreAllMocks()
	vi.unstubAllEnvs()
})

const json = () => JSON.parse(output.join("\n"))
const everything = () => [...output, ...errors].join("\n")
const noLeak = () => {
	for (const secret of secrets) expect(everything()).not.toContain(secret)
}
const typed = (value: string) => async () => value
const auditLines = () => (existsSync(join(root, "config", "audit.log")) ? readFileSync(join(root, "config", "audit.log"), "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [])

describe("references", () => {
	it("generate resolves them from the store and logs the read", async () => {
		expect(await main(["myapp", "development"], { vault: factory() })).toBe(0)
		const file = readFileSync(join(project, "apps", "backend", ".env.development"), "utf8")
		expect(file).toContain(`AUTH_API_TOKEN="${token}"`)
		noLeak()
		expect(auditLines()).toEqual([{ time: "2026-12-19T10:00:00.000Z", key: "myapp/development/backend/AUTH_API_TOKEN", command: "generate", cwd: "/work", parent: "zsh", touchId: false, cached: false }])
		expect(statSync(join(root, "config", "audit.log")).mode & 0o777).toBe(0o600)
		expect(store.reads).toEqual(["myapp/development/backend/AUTH_API_TOKEN"])
	})

	it("generate fails clearly when a key is missing from the store", async () => {
		store.data.clear()
		await expect(main(["myapp", "development"], { vault: factory() })).rejects.toThrow(/Not in the keychain vault: myapp\/development\/backend\/AUTH_API_TOKEN/)
	})

	it("generate fails without a store", async () => {
		const none = factory({ selection: { backend: "file" } })
		await expect(main(["myapp", "development"], { vault: none })).rejects.toThrow(/no secure store/)
	})

	it("list and get report them as stored in the vault, without length or hash", async () => {
		expect(await main(["list", "--json"], { vault: factory() })).toBe(0)
		const result = json()
		expect(result.vault).toBe("keychain")
		const backend = result.projects[0].targets.find((target: { name: string }) => target.name === "backend")
		const find = (name: string) => backend.variables.find((item: { name: string }) => item.name === name)
		expect(find("AUTH_API_TOKEN")).toMatchObject({ secret: true, stored: "vault" })
		expect(find("DATABASE_PASSWORD")).toMatchObject({ secret: true, stored: "config" })
		output = []
		expect(await main(["get", "myapp", "backend", "AUTH_API_TOKEN", "--json"], { vault: factory() })).toBe(0)
		const got = json()
		expect(got).toMatchObject({ present: true, secret: true, stored: "vault" })
		expect(got.length).toBeUndefined()
		expect(got.hash).toBeUndefined()
		output = []
		expect(await main(["get", "myapp", "backend", "AUTH_API_TOKEN", "--reveal", "--json"], { vault: factory() })).toBe(1)
		expect(json().error.code).toBe("secret_value")
		expect(store.reads).toEqual([])
		noLeak()
	})

	it("check reports a missing key as secret_missing without reading the store", async () => {
		store.data.clear()
		expect(await main(["check", "--json"], { vault: factory() })).toBe(1)
		const issue = json().issues.find((item: { code: string }) => item.code === "secret_missing")
		expect(issue).toMatchObject({ severity: "error", project: "myapp", env: "development", target: "backend", variable: "AUTH_API_TOKEN" })
		expect(store.reads).toEqual([])
	})

	it("check doesn't flag a generated file with references as stale", async () => {
		await main(["myapp", "development"], { vault: factory() })
		output = []
		await main(["check", "--json"], { vault: factory() })
		expect(json().issues.some((item: { code: string }) => item.code === "stale_env")).toBe(false)
	})
})

describe("dotgen set --secret", () => {
	it("stores the value in the vault and writes a reference to the config", async () => {
		expect(await main(["set", "--secret", "myapp", "backend", "DATABASE_PASSWORD", "--json"], { vault: factory(), askSecret: typed("NewTypedPw#9") })).toBe(0)
		expect(json()).toMatchObject({ secret: true, vault: "keychain", key: "myapp/development/backend/DATABASE_PASSWORD", length: 12 })
		expect(store.data.get("myapp/development/backend/DATABASE_PASSWORD")).toBe("NewTypedPw#9")
		const source = readFileSync(configFile, "utf8")
		expect(source).toContain('password: secret("myapp/development/backend/DATABASE_PASSWORD")')
		expect(source).not.toContain("NewTypedPw#9")
		expect(everything()).not.toContain("NewTypedPw#9")
		expect(await main(["check", "--json"], { vault: factory() })).toBe(1)
	})

	it("reuses the key of an existing reference and updates the store", async () => {
		await main(["set", "--secret", "myapp", "backend", "AUTH_API_TOKEN"], { vault: factory(), askSecret: typed("RotatedToken-77") })
		expect(store.data.get("myapp/development/backend/AUTH_API_TOKEN")).toBe("RotatedToken-77")
		expect(readFileSync(configFile, "utf8").match(/secret\("/g)).toHaveLength(1)
	})

	it("adds the secret import when the config only imports defineConfig", async () => {
		writeConfig("", "defineConfig")
		await main(["set", "--secret", "myapp", "backend", "DATABASE_PASSWORD"], { vault: factory(), askSecret: typed("AnotherPw!55") })
		expect(readFileSync(configFile, "utf8")).toMatch(/^import \{ defineConfig, secret \} from/)
		expect(await main(["list", "--json"], { vault: factory() })).toBe(0)
	})

	it("keeps writing plain text, with a warning, when there is no store", async () => {
		const none = factory({ selection: { backend: "file" } })
		expect(await main(["set", "--secret", "myapp", "backend", "DATABASE_PASSWORD"], { vault: none, askSecret: typed("PlainFallback#1") })).toBe(0)
		expect(readFileSync(configFile, "utf8")).toContain("PlainFallback#1")
		expect(errors.join("\n")).toContain("No secure store")
		expect(everything()).not.toContain("PlainFallback#1")
		output = []
		await main(["list", "--json"], { vault: none })
		expect(json().vault).toBe("file")
	})

	it("--dry-run stores nothing", async () => {
		const before = readFileSync(configFile, "utf8")
		await main(["set", "--secret", "myapp", "backend", "DATABASE_PASSWORD", "--dry-run"], { vault: factory(), askSecret: typed("DryRunPw!123") })
		expect(readFileSync(configFile, "utf8")).toBe(before)
		expect(store.data.has("myapp/development/backend/DATABASE_PASSWORD")).toBe(false)
	})
})

describe("dotgen vault migrate", () => {
	it("--dry-run lists what would move and changes nothing", async () => {
		const before = readFileSync(configFile, "utf8")
		expect(await main(["vault", "migrate", "--dry-run", "--json"], { vault: factory() })).toBe(0)
		expect(json()).toMatchObject({ dryRun: true, vault: "keychain", migrated: [{ key: "myapp/development/backend/DATABASE_PASSWORD", name: "DATABASE_PASSWORD" }] })
		expect(readFileSync(configFile, "utf8")).toBe(before)
		expect(store.data.size).toBe(1)
		noLeak()
	})

	it("moves plain secrets into the store, keeps a backup, and is idempotent", async () => {
		expect(await main(["vault", "migrate"], { vault: factory() })).toBe(0)
		const source = readFileSync(configFile, "utf8")
		expect(source).toContain('password: secret("myapp/development/backend/DATABASE_PASSWORD")')
		expect(source).not.toContain(password)
		expect(store.data.get("myapp/development/backend/DATABASE_PASSWORD")).toBe(password)
		expect(readFileSync(`${configFile}.bak`, "utf8")).toContain(password)
		expect(statSync(`${configFile}.bak`).mode & 0o777).toBe(0o600)
		expect(auditLines().map((line) => line.command)).toEqual(["migrate"])
		noLeak()

		output = []
		const again = readFileSync(configFile, "utf8")
		expect(await main(["vault", "migrate", "--json"], { vault: factory() })).toBe(0)
		expect(json().migrated).toEqual([])
		expect(readFileSync(configFile, "utf8")).toBe(again)
	})

	it("fails without a store and leaves the config alone", async () => {
		const before = readFileSync(configFile, "utf8")
		expect(await main(["vault", "migrate", "--json"], { vault: factory({ selection: { backend: "file" } }) })).toBe(1)
		expect(json().error.code).toBe("vault_unavailable")
		expect(readFileSync(configFile, "utf8")).toBe(before)
	})

	it("migrates shared secrets too", async () => {
		writeConfig('shared: { development: { backend: { smtp: { password: "SharedSmtpPw!1" } } } },')
		await main(["vault", "migrate"], { vault: factory() })
		expect(readFileSync(configFile, "utf8")).toContain('password: secret("shared/development/backend/SMTP_PASSWORD")')
		expect(store.data.get("shared/development/backend/SMTP_PASSWORD")).toBe("SharedSmtpPw!1")
	})
})

describe("dotgen vault status", () => {
	it("reports the backend, counts, plain secrets and missing references", async () => {
		store.data.clear()
		store.data.set("other/key", "x")
		expect(await main(["vault", "status", "--json"], { vault: factory() })).toBe(1)
		expect(json()).toMatchObject({
			vault: "keychain",
			touchId: false,
			secrets: 1,
			references: 1,
			plain: 1,
			missing: [{ key: "myapp/development/backend/AUTH_API_TOKEN", variable: "AUTH_API_TOKEN" }]
		})
		noLeak()
		output = []
		await main(["vault", "status"], { vault: factory() })
		expect(output.join("\n")).toContain("vault migrate")
	})

	it("is healthy when everything is stored", async () => {
		expect(await main(["vault", "status", "--json"], { vault: factory() })).toBe(0)
		expect(json().missing).toEqual([])
	})

	it("rejects an unknown subcommand", async () => {
		expect(await main(["vault", "nope", "--json"], { vault: factory() })).toBe(1)
		expect(json().error.code).toBe("usage")
	})
})

describe("Touch ID", () => {
	beforeEach(() => writeConfig('touchId: true, touchIdCache: "10m",'))

	it("asks before reading, logs that it was used, and caches per terminal", async () => {
		await main(["myapp", "development"], { vault: factory() })
		expect(prompts).toBe(1)
		expect(auditLines()[0]).toMatchObject({ touchId: true, cached: false })
		now += 5 * 60_000
		await main(["myapp", "development"], { vault: factory() })
		expect(prompts).toBe(1)
		expect(auditLines()[1]).toMatchObject({ touchId: true, cached: true })
		now += 6 * 60_000
		await main(["myapp", "development"], { vault: factory() })
		expect(prompts).toBe(2)
	})

	it("never caches for a process without a terminal", async () => {
		tty = undefined
		await main(["myapp", "development"], { vault: factory() })
		await main(["myapp", "development"], { vault: factory() })
		expect(prompts).toBe(2)
		expect(existsSync(join(root, "config", "touchid-cache.json"))).toBe(false)
	})

	it("a cache from another terminal doesn't count", async () => {
		await main(["myapp", "development"], { vault: factory() })
		tty = "ttys009"
		await main(["myapp", "development"], { vault: factory() })
		expect(prompts).toBe(2)
	})

	it("reads nothing when the touch is refused", async () => {
		answer = authAnswer("denied")
		await expect(main(["myapp", "development"], { vault: factory() })).rejects.toThrow(/refused/)
		expect(store.reads).toEqual([])
		expect(auditLines()).toEqual([])
	})

	it("reads nothing and says why when the helper is unavailable", async () => {
		answer = authAnswer("unavailable")
		await expect(main(["myapp", "development"], { vault: factory() })).rejects.toThrow(/isn't available.*no sensor/)
		expect(store.reads).toEqual([])
	})

	it("doesn't ask to list, check or show status", async () => {
		await main(["list"], { vault: factory() })
		await main(["check"], { vault: factory() })
		await main(["vault", "status"], { vault: factory() })
		expect(prompts).toBe(0)
	})

	it("rejects a bad cache duration in the config", async () => {
		writeConfig('touchId: true, touchIdCache: "soon",')
		expect(await main(["list", "--json"], { vault: factory() })).toBe(1)
		expect(json().error.code).toBe("config_invalid")
	})
})

describe("dotgen vault log", () => {
	it("lists reads, never values, and filters by age", async () => {
		now = Date.parse("2020-01-01T00:00:00Z")
		await main(["myapp", "development"], { vault: factory() })
		now += 3 * 86_400_000
		await main(["myapp", "development"], { vault: factory() })
		output = []
		expect(await main(["vault", "log", "--json"])).toBe(0)
		expect(json().entries).toHaveLength(2)
		output = []
		expect(await main(["vault", "log", "--since", "1d", "--json"])).toBe(0)
		expect(json().entries).toHaveLength(0)
		output = []
		await main(["vault", "log"])
		expect(output.join("\n")).toContain("generate  myapp/development/backend/AUTH_API_TOKEN  zsh")
		noLeak()
	})

	it("fails on a bad --since", async () => {
		expect(await main(["vault", "log", "--since", "yesterday", "--json"])).toBe(1)
		expect(json().error.code).toBe("usage")
	})
})

describe("secrets never reach the output of the vault commands", () => {
	const commands: string[][] = [
		["vault", "status"],
		["vault", "migrate"],
		["vault", "migrate", "--dry-run"],
		["vault", "log"],
		["list"],
		["get", "myapp", "backend", "AUTH_API_TOKEN"],
		["check"],
		["myapp", "development", "--dry-run", "-v"],
		["set", "--secret", "myapp", "backend", "AUTH_API_TOKEN"]
	]
	for (const command of commands) {
		for (const mode of [[], ["--json"]]) {
			it(`${command.join(" ")} ${mode.join(" ")}`.trim(), async () => {
				await main([...command, ...mode], { vault: factory(), askSecret: typed("TypedNew-Secret1") })
				noLeak()
				expect(everything()).not.toContain("TypedNew-Secret1")
			})
		}
	}

	it("holds with Touch ID on and with a missing key", async () => {
		writeConfig("touchId: true,")
		store.data.clear()
		for (const command of [["myapp", "development"], ["check"], ["vault", "status"]]) {
			await main(command, { vault: factory() }).catch(() => undefined)
		}
		noLeak()
	})
})
