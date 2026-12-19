// agent.test.ts
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { main } from "../src/commands.ts"

const secrets = ["Sup3rS3cretPw!", "svc_user_77x", "UrlPassw0rd", "TokenValue123456"]

let root: string
let project: string
let configFile: string
let output: string[]
let errors: string[]

function writeConfig(body = "") {
	const config = `export default {
	secret: ["backend.database.user"],
	shared: {
		development: { backend: { database: { server: "db-dev", port: 1433 } } },
		production: { backend: { database: { server: "db-prod" } } }
	},
	projects: {
		myapp: {
			path: ${JSON.stringify(project)},
			ports: { backend: 3791, frontend: 5791 },
			targets: {
				backend: { dir: "apps/backend", loader: "bun" },
				frontend: { dir: "apps/frontend", loader: "vite" }
			},
			derive: (context) => ({
				backend: { backendPort: context.port.backend }
			}),
			development: {
				backend: {
					database: { name: "MYAPP", user: "svc_user_77x", password: "Sup3rS3cretPw!" },
					mailer: { transport: "smtp://bob:UrlPassw0rd@mail.example.com" },
					auth: { apiToken: "TokenValue123456" },
					featureOn: true
				},
				frontend: { vite: { apiUrl: "https://localhost:3791" } }
			},
			production: { backend: { database: { name: "MYAPP_PROD" } } }
		}${body}
	}
}
`
	writeFileSync(configFile, config, { mode: 0o600 })
}

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "dotgen-agent-"))
	project = join(root, "myapp")
	mkdirSync(join(project, "apps", "backend"), { recursive: true })
	mkdirSync(join(project, "apps", "frontend"), { recursive: true })
	spawnSync("git", ["init", "-q"], { cwd: project })
	writeFileSync(join(project, ".gitignore"), ".env.*\n")
	mkdirSync(join(root, "config"))
	configFile = join(root, "config", "config.ts")
	vi.stubEnv("DOTGEN_CONFIG_DIR", join(root, "config"))
	vi.stubEnv("HOME", join(root, "home"))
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
const typed = (value: string | undefined) => async () => value
const codes = (issues: Array<{ code: string }>) => issues.map((issue) => issue.code)

describe("dotgen list", () => {
	it("--json describes projects, targets, variables and ports without values", async () => {
		expect(await main(["list", "--json"])).toBe(0)
		const [entry] = json().projects
		expect(entry).toMatchObject({ name: "myapp", seed: null, ports: { backend: 3791, frontend: 5791 }, environments: ["development", "production"] })
		const backend = entry.targets.find((target: { name: string }) => target.name === "backend")
		expect(backend).toMatchObject({ dir: "apps/backend", loader: "bun" })
		const find = (name: string) => backend.variables.find((item: { name: string }) => item.name === name)
		expect(find("DATABASE_SERVER")).toMatchObject({
			secret: false,
			environments: { development: { hasValue: true, type: "string", source: "shared" }, production: { hasValue: true, source: "shared" } }
		})
		expect(find("DATABASE_PORT").environments.production).toEqual({ hasValue: false })
		expect(find("BACKEND_PORT").environments.development.source).toBe("derived")
		expect(find("DATABASE_NAME").environments.development.source).toBe("project")
		expect(find("DATABASE_PASSWORD").secret).toBe(true)
		expect(find("DATABASE_USER").secret).toBe(true)
		expect(find("MAILER_TRANSPORT").secret).toBe(true)
		expect(find("FEATURE_ON").environments.development.type).toBe("boolean")
		expect(output.join("")).not.toContain("\u001b")
	})

	it("filters by project and fails as JSON for an unknown one", async () => {
		expect(await main(["list", "myapp"])).toBe(0)
		expect(output[0]).toContain("myapp")
		output = []
		expect(await main(["list", "nope", "--json"])).toBe(1)
		expect(json()).toEqual({ error: { code: "project_not_found", message: expect.stringContaining("nope") } })
	})
})

describe("dotgen get", () => {
	it("returns metadata and a hash, never the value", async () => {
		expect(await main(["get", "myapp", "backend", "DATABASE_SERVER", "--json"])).toBe(0)
		expect(json()).toEqual({
			project: "myapp",
			target: "backend",
			env: "development",
			name: "DATABASE_SERVER",
			present: true,
			secret: false,
			type: "string",
			length: 6,
			hash: expect.stringMatching(/^[0-9a-f]{12}$/),
			source: "shared"
		})
	})

	it("--reveal prints non-secret values", async () => {
		expect(await main(["get", "myapp", "backend", "DATABASE_PORT", "--reveal", "--json"])).toBe(0)
		expect(json().value).toBe(1433)
	})

	it("--reveal never prints a secret", async () => {
		for (const name of ["DATABASE_PASSWORD", "DATABASE_USER", "MAILER_TRANSPORT"]) {
			output = []
			expect(await main(["get", "myapp", "backend", name, "--reveal", "--json"])).toBe(1)
			expect(json().error.code).toBe("secret_value")
		}
		for (const secret of secrets) expect(everything()).not.toContain(secret)
	})

	it("gives a secret's metadata without its value", async () => {
		await main(["get", "myapp", "backend", "DATABASE_PASSWORD", "--json"])
		const result = json()
		expect(result).toMatchObject({ present: true, secret: true, length: 14 })
		expect(result.value).toBeUndefined()
		expect(Object.keys(result)).not.toContain("hash")
		output = []
		await main(["get", "myapp", "backend", "DATABASE_PASSWORD"])
		expect(output.join("\n")).not.toContain("sha256")
	})

	it("reports a missing variable and bad targets or environments", async () => {
		expect(await main(["get", "myapp", "backend", "NOPE", "--json"])).toBe(0)
		expect(json()).toMatchObject({ present: false })
		output = []
		expect(await main(["get", "myapp", "nope", "X", "--json"])).toBe(1)
		expect(json().error.code).toBe("target_not_found")
		output = []
		expect(await main(["get", "myapp", "backend", "X", "--env", "staging", "--json"])).toBe(1)
		expect(json().error.code).toBe("env_not_found")
	})
})

describe("dotgen set", () => {
	it("edits a non-secret value in the config", async () => {
		expect(await main(["set", "myapp", "backend", "DATABASE_PORT", "1500", "--json"])).toBe(0)
		expect(json()).toMatchObject({ changed: true, created: false, secret: false, type: "number", value: 1500, next: "dotgen myapp development" })
		expect(readFileSync(configFile, "utf8")).toContain("port: 1500")
		output = []
		await main(["get", "myapp", "backend", "DATABASE_PORT", "--reveal", "--json"])
		expect(json().value).toBe(1500)
	})

	it("changes nothing when the value is already that", async () => {
		const before = readFileSync(configFile, "utf8")
		expect(await main(["set", "myapp", "backend", "DATABASE_PORT", "1433", "--json"])).toBe(0)
		expect(json().changed).toBe(false)
		expect(readFileSync(configFile, "utf8")).toBe(before)
	})

	it("adds a new variable, including a VITE_ one in a vite target", async () => {
		expect(await main(["set", "myapp", "frontend", "VITE_FEATURE_FLAG", "true", "--json"])).toBe(0)
		expect(json()).toMatchObject({ created: true, type: "boolean" })
		expect(readFileSync(configFile, "utf8")).toContain("featureFlag: true")
		expect(await main(["set", "myapp", "backend", "database.timeout", "30"])).toBe(0)
		expect(readFileSync(configFile, "utf8")).toContain("timeout: 30")
	})

	it("rejects a value of the wrong type", async () => {
		expect(await main(["set", "myapp", "backend", "DATABASE_PORT", "abc", "--json"])).toBe(1)
		expect(json().error.code).toBe("invalid_value")
	})

	it("--dry-run writes nothing", async () => {
		const before = readFileSync(configFile, "utf8")
		expect(await main(["set", "myapp", "backend", "DATABASE_PORT", "1600", "--dry-run", "--json"])).toBe(0)
		expect(json()).toMatchObject({ dryRun: true, changed: true })
		expect(readFileSync(configFile, "utf8")).toBe(before)
	})

	it("restores the config when the value can't be written safely", async () => {
		const before = readFileSync(configFile, "utf8")
		expect(await main(["set", "myapp", "backend", "database.note", 'say "hi"', "--json"])).toBe(1)
		expect(json().error.code).toBe("config_invalid")
		expect(readFileSync(configFile, "utf8")).toBe(before)
	})

	it("refuses a secret as an argument and says who must run it", async () => {
		const before = readFileSync(configFile, "utf8")
		expect(await main(["set", "myapp", "backend", "DATABASE_PASSWORD", "NewPassw0rd!x", "--json"])).toBe(1)
		const { error } = json()
		expect(error.code).toBe("secret_variable")
		expect(error.message).toContain("dotgen set --secret myapp backend DATABASE_PASSWORD")
		expect(everything()).not.toContain("NewPassw0rd!x")
		expect(readFileSync(configFile, "utf8")).toBe(before)

		output = []
		expect(await main(["set", "myapp", "backend", "database.dsnx", "smtp://a:Pw12345@h.example.com", "--json"])).toBe(1)
		expect(everything()).not.toContain("Pw12345")
	})

	it("--secret never takes the value as an argument", async () => {
		expect(await main(["set", "--secret", "myapp", "backend", "DATABASE_PASSWORD", "ArgSecret99", "--json"], { askSecret: typed("x") })).toBe(1)
		expect(json().error.code).toBe("secret_argument")
		expect(everything()).not.toContain("ArgSecret99")
	})

	it("--secret fails without a terminal and tells the agent to ask the user", async () => {
		expect(await main(["set", "--secret", "myapp", "backend", "DATABASE_PASSWORD", "--json"])).toBe(1)
		const { error } = json()
		expect(error.code).toBe("no_tty")
		expect(error.message).toContain("Ask the user")
	})

	it("--secret stores what the person types and never prints it", async () => {
		expect(await main(["set", "--secret", "myapp", "backend", "DATABASE_PASSWORD"], { askSecret: typed("TypedSecret#42") })).toBe(0)
		expect(readFileSync(configFile, "utf8")).toContain("TypedSecret#42")
		expect(everything()).not.toContain("TypedSecret#42")
		expect(everything()).toContain("14 chars")
	})

	it("--secret on a plainly named variable marks it secret in the config", async () => {
		expect(await main(["set", "--secret", "myapp", "backend", "database.owner", "--json"], { askSecret: typed("OwnerValue777") })).toBe(0)
		expect(readFileSync(configFile, "utf8")).toContain('"backend.database.owner"')
		output = []
		expect(await main(["get", "myapp", "backend", "DATABASE_OWNER", "--reveal", "--json"])).toBe(1)
		expect(json().error.code).toBe("secret_value")
		expect(everything()).not.toContain("OwnerValue777")
	})
})

describe("dotgen check", () => {
	it("reports stale generated files, then passes after generating", async () => {
		expect(await main(["check", "--json"])).toBe(1)
		const result = json()
		expect(result.ok).toBe(false)
		expect(codes(result.issues)).toContain("stale_types")

		await main(["myapp", "development"])
		await main(["myapp", "production"])
		output = []
		expect(await main(["check", "myapp", "--json"])).toBe(0)
		const clean = json()
		expect(clean).toMatchObject({ ok: true, errors: 0 })
		expect(codes(clean.issues)).toContain("missing_variable")
	})

	it("detects a generated file that no longer matches the config", async () => {
		await main(["myapp", "development"])
		await main(["myapp", "production"])
		await main(["set", "myapp", "backend", "DATABASE_PORT", "1501"])
		output = []
		expect(await main(["check", "--json"])).toBe(1)
		const stale = json().issues.find((issue: { code: string }) => issue.code === "stale_env")
		expect(stale).toMatchObject({ project: "myapp", env: "development", target: "backend", severity: "error" })
	})

	it("flags port collisions across projects", async () => {
		writeConfig(`,
		other: { path: ${JSON.stringify(project)}, ports: { backend: 3791 }, targets: { backend: { dir: "apps/backend", loader: "bun" } } }`)
		expect(await main(["check", "--json"])).toBe(1)
		expect(codes(json().issues)).toContain("port_conflict")
	})

	it("flags values no loader can read", async () => {
		writeFileSync(configFile, readFileSync(configFile, "utf8").replace('name: "MYAPP",', 'name: "my\\\\",'))
		expect(await main(["check", "--json"])).toBe(1)
		expect(codes(json().issues)).toContain("unsafe_value")
	})

	it("keeps the human output", async () => {
		expect(await main(["check"])).toBe(1)
		expect(errors.some((line) => line.startsWith("✗ "))).toBe(true)
	})
})

describe("secrets never reach the output", () => {
	const commands: string[][] = [
		["list"],
		["list", "myapp"],
		["get", "myapp", "backend", "DATABASE_PASSWORD"],
		["get", "myapp", "backend", "DATABASE_PASSWORD", "--reveal"],
		["get", "myapp", "backend", "DATABASE_USER", "--reveal"],
		["get", "myapp", "backend", "MAILER_TRANSPORT", "--reveal"],
		["get", "myapp", "backend", "AUTH_API_TOKEN"],
		["get", "myapp", "backend", "AUTH_API_TOKEN", "--reveal"],
		["set", "myapp", "backend", "AUTH_API_TOKEN", "x"],
		["set", "myapp", "backend", "DATABASE_PASSWORD", "x", "--dry-run"],
		["set", "--secret", "myapp", "backend", "DATABASE_PASSWORD"],
		["set", "myapp", "backend", "DATABASE_PORT", "1700", "--dry-run"],
		["check"],
		["check", "myapp"],
		["ports"],
		["myapp", "development", "--dry-run", "-v"]
	]

	for (const command of commands) {
		for (const mode of [[], ["--json"]]) {
			it(`${command.join(" ")} ${mode.join(" ")}`.trim(), async () => {
				await main([...command, ...mode])
				for (const secret of secrets) expect(everything()).not.toContain(secret)
			})
		}
	}

	it("holds after the generated files are written and checked", async () => {
		await main(["myapp", "development"])
		await main(["check", "--json"])
		await main(["check"])
		for (const secret of secrets) expect(everything()).not.toContain(secret)
	})

	it("holds when the config can't be parsed", async () => {
		writeFileSync(configFile, readFileSync(configFile, "utf8").replace('password: "Sup3rS3cretPw!"', 'password: "Sup3rS3cretPw!" oops UrlPassw0rd'))
		const attempts = [["list"], ["get", "myapp", "backend", "X"], ["set", "myapp", "backend", "X", "1"], ["check"], ["set", "--secret", "myapp", "backend", "DATABASE_PASSWORD"]]
		for (const command of attempts) {
			for (const mode of [[], ["--json"]]) {
				output = []
				errors = []
				expect(await main([...command, ...mode], { askSecret: typed("zzz") })).toBe(1)
				for (const secret of secrets) expect(everything()).not.toContain(secret)
			}
		}
	})

	it("holds when the config doesn't match the schema", async () => {
		writeFileSync(configFile, readFileSync(configFile, "utf8").replace("ports: { backend: 3791", 'ports: { backend: "Sup3rS3cretPw!"'))
		expect(await main(["check", "--json"])).toBe(1)
		expect(everything()).not.toContain("Sup3rS3cretPw!")
	})

	it("holds when a secret repeats across projects", async () => {
		writeConfig(`,
		other: { path: ${JSON.stringify(project)}, targets: { backend: { dir: "apps/backend", loader: "bun" } }, development: { backend: { database: { name: "MYAPP", password: "Sup3rS3cretPw!" } } } }`)
		await main(["check", "--json"])
		await main(["list", "--json"])
		for (const secret of secrets) expect(everything()).not.toContain(secret)
	})
})

describe("JSON errors", () => {
	it("reports usage and argument errors as JSON", async () => {
		expect(await main(["get", "myapp", "--json"])).toBe(1)
		expect(json().error.code).toBe("usage")
		output = []
		expect(await main(["list", "--bogus", "--json"])).toBe(1)
		expect(json().error.code).toBe("usage")
		expect(errors).toEqual([])
	})

	it("reports a missing config as JSON", async () => {
		vi.stubEnv("DOTGEN_CONFIG_DIR", join(root, "none"))
		expect(await main(["list", "--json"])).toBe(1)
		expect(json().error.code).toBe("config_missing")
	})
})

describe("dotgen skill install", () => {
	it("installs into ~/.claude/skills/dotgen and is idempotent", async () => {
		expect(await main(["skill", "install", "--json"])).toBe(0)
		const first = json()
		expect(first.status).toBe("created")
		expect(first.file).toBe(join(root, "home", ".claude", "skills", "dotgen", "SKILL.md"))
		expect(readFileSync(first.file, "utf8")).toMatch(/^---\nname: dotgen\n/)
		output = []
		await main(["skill", "install", "--json"])
		expect(json().status).toBe("unchanged")
	})

	it("--print outputs the skill without installing", async () => {
		expect(await main(["skill", "install", "--print"])).toBe(0)
		expect(output.join("\n")).toContain("name: dotgen")
		expect(() => readFileSync(join(root, "home", ".claude", "skills", "dotgen", "SKILL.md"))).toThrow()
	})

	it("--to installs elsewhere", async () => {
		await main(["skill", "install", "--to", join(root, "skills-here"), "--json"])
		expect(json().file).toBe(join(root, "skills-here", "SKILL.md"))
	})
})
