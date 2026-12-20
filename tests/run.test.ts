// run.test.ts
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { main } from "../src/commands.ts"
import type { VaultFactory } from "../src/vault/types.ts"
import { openVault } from "../src/vault/vault.ts"
import { MemoryStore } from "./support/memoryStore.ts"

const index = join(import.meta.dirname, "..", "src", "index.ts")
const password = "Sup3rS3cretPw!"
const token = "TokenValue123456"

let root: string
let project: string
let probe: string
let output: string[]
let errors: string[]
let store: MemoryStore
let touchPrompts: number

const factory: VaultFactory = (config, command) =>
	openVault(config, command, {
		selection: { backend: "keychain", store },
		authenticate: () => {
			touchPrompts++
			return { status: "ok" }
		},
		tty: () => undefined,
		parent: () => "test",
		cwd: () => "/work"
	})

function writeConfig(extra = "") {
	writeFileSync(
		join(root, "config", "config.ts"),
		`import { defineConfig, secret } from ${JSON.stringify(index)}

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
				backend: { database: { name: "MYAPP", password: ${JSON.stringify(password)} }, auth: { apiToken: secret("myapp/development/backend/TOKEN") } },
				frontend: { vite: { apiUrl: "https://localhost:3791", mapsKey: secret("myapp/development/frontend/VITE_MAPS_KEY") } }
			}
		}
	}
})
`,
		{ mode: 0o600 }
	)
}

const dumpEnv = (names: string[]) => [
	"-e",
	`require("fs").writeFileSync(process.argv[1], JSON.stringify(Object.fromEntries(${JSON.stringify(names)}.map((name) => [name, process.env[name] ?? null]))))`,
	probe
]

beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), "dotgen-run-"))
	project = join(root, "myapp")
	mkdirSync(join(project, "apps", "backend"), { recursive: true })
	mkdirSync(join(project, "apps", "frontend"), { recursive: true })
	probe = join(root, "probe.json")
	mkdirSync(join(root, "config"))
	vi.stubEnv("DOTGEN_CONFIG_DIR", join(root, "config"))
	vi.stubEnv("HOME", join(root, "home"))
	store = new MemoryStore()
	store.data.set("myapp/development/backend/TOKEN", token)
	store.data.set("myapp/development/frontend/VITE_MAPS_KEY", "maps-key-1234")
	touchPrompts = 0
	writeConfig()
	output = []
	errors = []
	vi.spyOn(console, "log").mockImplementation((line: string) => void output.push(line))
	vi.spyOn(console, "error").mockImplementation((line: string) => void errors.push(line))
	process.chdir(join(project, "apps", "backend"))
})

afterEach(() => {
	process.chdir(import.meta.dirname)
	vi.restoreAllMocks()
	vi.unstubAllEnvs()
})

describe("dotgen run", () => {
	it("passes the target's variables, secrets included, to the command", async () => {
		const code = await main(["run", "--", process.execPath, ...dumpEnv(["DATABASE_NAME", "DATABASE_PASSWORD", "AUTH_API_TOKEN", "DATABASE_PORT"])], { vault: factory })
		expect(code).toBe(0)
		expect(JSON.parse(readFileSync(probe, "utf8"))).toEqual({ DATABASE_NAME: "MYAPP", DATABASE_PASSWORD: password, AUTH_API_TOKEN: token, DATABASE_PORT: null })
	})

	it("prints nothing about values, writes no file, and logs the read", async () => {
		await main(["run", "--", process.execPath, ...dumpEnv(["AUTH_API_TOKEN"])], { vault: factory })
		expect([...output, ...errors].join("\n")).not.toContain(token)
		expect([...output, ...errors].join("\n")).not.toContain(password)
		expect(output).toEqual([])
		expect(readdirSync(join(project, "apps", "backend"))).toEqual([])
		const log = readFileSync(join(root, "config", "audit.log"), "utf8")
		expect(log).toContain('"command":"run"')
		expect(log).not.toContain(token)
	})

	it("forwards the exit code", async () => {
		expect(await main(["run", "--", process.execPath, "-e", "process.exit(7)"], { vault: factory })).toBe(7)
	})

	it("forwards flags that belong to the command", async () => {
		expect(await main(["run", "--env", "development", "--", process.execPath, "-e", "process.exit(process.argv.length)", "--", "--port", "3000"], { vault: factory })).toBe(3)
	})

	it("forwards a signal to the child and reports 128 + signal", async () => {
		const code = await main(["run", "--", process.execPath, "-e", "process.kill(process.pid, 'SIGTERM'); setTimeout(() => {}, 5000)"], { vault: factory })
		expect(code).toBe(143)
	})

	// A child that reports on the probe file which signals it got, and stays up until SIGTERM.
	const signalCounter = () => [
		"-e",
		`const fs = require("fs"); const seen = []; const save = () => fs.writeFileSync(process.argv[1], JSON.stringify(seen));
process.on("SIGINT", () => { seen.push("INT"); save() }); process.on("SIGTERM", () => { seen.push("TERM"); save(); process.exit(0) });
save(); setTimeout(() => {}, 20000)`,
		probe
	]
	const seenSignals = async (minimum: number): Promise<string[]> => {
		for (let attempt = 0; attempt < 200; attempt++) {
			const seen = existsSync(probe) ? (JSON.parse(readFileSync(probe, "utf8") || "[]") as string[]) : []
			if (seen.length >= minimum) return seen
			await new Promise((wake) => setTimeout(wake, 25))
		}
		return []
	}

	it("forwards SIGTERM sent to dotgen to the child", async () => {
		const running = main(["run", "--", process.execPath, ...signalCounter()], { vault: factory })
		await seenSignals(0)
		await new Promise((wake) => setTimeout(wake, 300))
		process.kill(process.pid, "SIGTERM")
		expect(await running).toBe(0)
		expect(await seenSignals(1)).toEqual(["TERM"])
	})

	it("forwards SIGINT without a terminal, but doesn't double it at one (the terminal already sent it)", async () => {
		const piped = main(["run", "--", process.execPath, ...signalCounter()], { vault: factory, interactive: false })
		await new Promise((wake) => setTimeout(wake, 300))
		process.kill(process.pid, "SIGINT")
		expect(await seenSignals(1)).toEqual(["INT"])
		process.kill(process.pid, "SIGTERM")
		await piped

		writeFileSync(probe, "[]")
		const interactive = main(["run", "--", process.execPath, ...signalCounter()], { vault: factory, interactive: true })
		await new Promise((wake) => setTimeout(wake, 300))
		process.kill(process.pid, "SIGINT")
		await new Promise((wake) => setTimeout(wake, 300))
		expect(JSON.parse(readFileSync(probe, "utf8"))).toEqual([])
		process.kill(process.pid, "SIGTERM")
		await interactive
	})

	it("picks the target from the current folder, or --target", async () => {
		process.chdir(join(project, "apps", "frontend"))
		await main(["run", "--", process.execPath, ...dumpEnv(["VITE_MAPS_KEY", "AUTH_API_TOKEN"])], { vault: factory })
		expect(JSON.parse(readFileSync(probe, "utf8"))).toEqual({ VITE_MAPS_KEY: "maps-key-1234", AUTH_API_TOKEN: null })
		process.chdir(project)
		await expect(main(["run", "--", process.execPath, "-e", "0"], { vault: factory })).rejects.toThrow(/--target/)
		await main(["run", "--target", "frontend", "--", process.execPath, ...dumpEnv(["VITE_MAPS_KEY"])], { vault: factory })
		expect(JSON.parse(readFileSync(probe, "utf8"))).toEqual({ VITE_MAPS_KEY: "maps-key-1234" })
	})

	it("asks for Touch ID once per run", async () => {
		writeConfig("touchId: true,")
		await main(["run", "--", process.execPath, "-e", "0"], { vault: factory })
		expect(touchPrompts).toBe(1)
	})

	it("doesn't start the command when Touch ID is refused or a key is missing", async () => {
		store.data.clear()
		await expect(main(["run", "--", process.execPath, ...dumpEnv(["AUTH_API_TOKEN"])], { vault: factory })).rejects.toThrow(/Not in the keychain vault/)
		expect(existsSync(probe)).toBe(false)
	})

	it("needs a command after --", async () => {
		await expect(main(["run"], { vault: factory })).rejects.toThrow(/Usage: dotgen run/)
		await expect(main(["run", process.execPath], { vault: factory })).rejects.toThrow(/Usage: dotgen run/)
	})

	it("reports a command that doesn't exist", async () => {
		await expect(main(["run", "--", "dotgen-no-such-program"], { vault: factory })).rejects.toMatchObject({ message: expect.stringMatching(/Couldn't run.*not found/), exitCode: 127 })
	})

	it("lets Vite read VITE_ variables from the process environment", async () => {
		const vite = import.meta.resolve("vite")
		const script = `const { loadEnv } = await import(process.argv[1]); const env = loadEnv("development", process.argv[2], "VITE_"); require("fs").writeFileSync(process.argv[3], JSON.stringify(env))`
		process.chdir(join(project, "apps", "frontend"))
		const code = await main(["run", "--", process.execPath, "--input-type=module", "-e", script.replace('require("fs")', 'process.getBuiltinModule("fs")'), vite, join(project, "apps", "frontend"), probe], { vault: factory })
		expect(code).toBe(0)
		expect(JSON.parse(readFileSync(probe, "utf8"))).toMatchObject({ VITE_MAPS_KEY: "maps-key-1234", VITE_API_URL: "https://localhost:3791" })
	})
})

describe("dotgen run, without the vault", () => {
	it("works with plain values only", async () => {
		writeFileSync(
			join(root, "config", "config.ts"),
			`export default { projects: { myapp: { path: ${JSON.stringify(project)}, targets: { backend: { dir: "apps/backend", loader: "bun" } }, development: { backend: { greeting: "hola" } } } } }\n`
		)
		expect(await main(["run", "--", process.execPath, ...dumpEnv(["GREETING"])])).toBe(0)
		expect(JSON.parse(readFileSync(probe, "utf8"))).toEqual({ GREETING: "hola" })
	})
})
