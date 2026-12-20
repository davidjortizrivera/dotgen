// helperStore.test.ts
import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { parseConfig } from "../src/config.ts"
import { vaultAccess } from "../src/vault/access.ts"
import { KeychainHelperStore } from "../src/vault/helperStore.ts"
import { KeychainStore } from "../src/vault/keychain.ts"
import { runCommand } from "../src/vault/runner.ts"
import { selectVault } from "../src/vault/select.ts"
import { helperPath } from "../src/vault/touchid.ts"
import { openVault } from "../src/vault/vault.ts"
import { fakeRunner } from "./support/memoryStore.ts"

const secret = "Sup3r S3cret\"with\\quotes$and'more"

function fakeHelper(): string {
	const file = join(mkdtempSync(join(tmpdir(), "dotgen-helper-")), "dotgen-auth")
	writeFileSync(file, "#!/bin/sh\nexit 0\n")
	chmodSync(file, 0o755)
	return file
}

describe("helper store (fake runner)", () => {
	it("hands the secret to the helper on stdin, never in argv", () => {
		const { runner, calls } = fakeRunner()
		new KeychainHelperStore(runner, "/h/dotgen-auth", { touchId: true }).set("myapp/dev/X", secret)
		expect(calls[0]!.command).toBe("/h/dotgen-auth")
		expect(calls[0]!.args.slice(0, 4)).toEqual(["keychain", "store", "--key", "myapp/dev/X"])
		expect(calls[0]!.args).toContain("--touch-id")
		expect(calls[0]!.input).toBe(secret)
		expect(calls[0]!.args.join(" ")).not.toContain("Sup3r")
	})

	it("reads many keys in one call and decodes them", () => {
		const { runner, calls } = fakeRunner(() => ({ stdout: JSON.stringify({ a: "one", b: `dotgen-b64:${Buffer.from("two\nlines").toString("base64")}` }) }))
		const found = new KeychainHelperStore(runner, "/h").getMany(["a", "b", "c"], { reason: "why" })
		expect([...found]).toEqual([["a", "one"], ["b", "two\nlines"]])
		expect(calls).toHaveLength(1)
		expect(calls[0]!.args).toEqual(["keychain", "read", "--key", "a", "--key", "b", "--key", "c", "--touch-id", "--reason", "why"])
	})

	it("maps the helper's exit codes to clear errors", () => {
		const code = (status: number) => () => new KeychainHelperStore(fakeRunner(() => ({ status, stderr: "boom\n" })).runner, "/h").get("k")
		expect(code(1)).toThrow(/Touch ID was refused/)
		expect(code(2)).toThrow(/isn't available/)
		expect(code(5)).toThrow(/Always Allow/)
		expect(code(4)).toThrow(/couldn't read a secret: boom/)
		expect(new KeychainHelperStore(fakeRunner(() => ({ status: 3 })).runner, "/h").has("k")).toBe(false)
		expect(() => new KeychainHelperStore(fakeRunner(() => ({ status: null, error: new Error("ENOENT") })).runner, "/h").has("k")).toThrow(/helper couldn't run/)
		expect(() => new KeychainHelperStore(fakeRunner(() => ({ stdout: "not json" })).runner, "/h").list()).toThrow(/isn't JSON/)
	})
})

describe("selecting the helper", () => {
	it("is opt-in: security stays the default", () => {
		const { runner } = fakeRunner()
		expect(selectVault(runner, "darwin", undefined).store).toBeInstanceOf(KeychainStore)
		expect(selectVault(runner, "darwin", undefined, { access: "security" }).store).toBeInstanceOf(KeychainStore)
		expect(selectVault(runner, "darwin", undefined, { access: "helper", helper: fakeHelper() }).store).toBeInstanceOf(KeychainHelperStore)
	})

	it("fails closed when the helper is missing, instead of falling back to security", () => {
		const { runner } = fakeRunner()
		expect(() => selectVault(runner, "darwin", undefined, { access: "helper", helper: join(tmpdir(), "no-such-helper") })).toThrow(/keychainAccess is "helper"/)
	})

	it("is ignored where there's no keychain", () => {
		const { runner } = fakeRunner()
		expect(selectVault(runner, "linux", undefined, { access: "helper" }).backend).toBe("libsecret")
	})
})

const realHelper = process.platform === "darwin" && existsSync(helperPath())

describe.skipIf(!realHelper)("helper store and access moves (a throwaway keychain, no prompts)", () => {
	let dir: string
	let keychain: string
	let before: string
	let security: KeychainStore
	let helper: KeychainHelperStore

	const tool = (...args: string[]) => spawnSync("/usr/bin/security", args, { encoding: "utf8" })

	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), "dotgen-kc-"))
		keychain = join(dir, "test.keychain-db")
		before = tool("list-keychains", "-d", "user").stdout
		expect(tool("create-keychain", "-p", "pw-test", keychain).status).toBe(0)
		expect(tool("unlock-keychain", "-p", "pw-test", keychain).status).toBe(0)
		expect(tool("set-keychain-settings", keychain).status).toBe(0)
		expect(tool("show-keychain-info", keychain).stderr).toContain("no-timeout")
		security = new KeychainStore(runCommand, keychain)
		helper = new KeychainHelperStore(runCommand, helperPath(), { keychain, noPrompt: true })
	})

	afterAll(() => {
		tool("delete-keychain", keychain)
		rmSync(dir, { recursive: true, force: true })
		expect(tool("list-keychains", "-d", "user").stdout).toBe(before)
	})

	it("stores, reads, updates, lists and deletes", () => {
		expect(helper.has("p/dev/A")).toBe(false)
		helper.set("p/dev/A", secret)
		expect(helper.has("p/dev/A")).toBe(true)
		expect(helper.get("p/dev/A")).toBe(secret)
		helper.set("p/dev/A", "second")
		expect(helper.get("p/dev/A")).toBe("second")
		helper.set("p/dev/B", "line one\nline two ñ")
		expect(helper.get("p/dev/B")).toBe("line one\nline two ñ")
		helper.set("p/dev/C", "x".repeat(20000))
		expect([...helper.getMany(["p/dev/A", "p/dev/B", "p/dev/NOPE"]).keys()]).toEqual(["p/dev/A", "p/dev/B"])
		expect(helper.list()).toEqual(["p/dev/A", "p/dev/B", "p/dev/C"])
		expect(security.list()).toEqual(["p/dev/A", "p/dev/B", "p/dev/C"])
		helper.delete("p/dev/A")
		helper.delete("p/dev/A")
		expect(helper.get("p/dev/A")).toBeUndefined()
	})

	it("trusts only the helper: the access list doesn't name `security`", () => {
		helper.set("p/dev/ACL", "x")
		const dump = tool("dump-keychain", "-a", keychain).stdout
		const block = dump.split(/^keychain:/m).find((item) => item.includes('"acct"<blob>="p/dev/ACL"'))!
		expect(block).toContain("dotgen-auth")
		expect(block).not.toContain("/usr/bin/security")
		expect(security.accessModes().get("p/dev/ACL")).toBe("helper")
		security.set("p/dev/SEC", "y")
		expect(security.accessModes().get("p/dev/SEC")).toBe("security")
	})

	it("moves items between the two modes and records the choice in the config", async () => {
		const file = join(dir, "config.ts")
		writeFileSync(file, 'export default { projects: {} }\n', { mode: 0o600 })
		const config = parseConfig({ projects: {} }, file)
		const open = (access: "security" | "helper") => openVault(config, "access", { selection: { backend: "keychain", store: access === "helper" ? helper : security }, stores: { security, helper } })
		security.set("p/dev/M1", "one")
		security.set("p/dev/M2", "two\nlines")

		const dry = await vaultAccess(config, file, "helper", open("security"), true)
		expect(dry.moved).toContain("p/dev/M1")
		expect(security.accessModes().get("p/dev/M1")).toBe("security")
		expect(readFileSync(file, "utf8")).not.toContain("keychainAccess")

		const toHelper = await vaultAccess(config, file, "helper", open("security"), false)
		expect(toHelper.moved).toEqual(expect.arrayContaining(["p/dev/M1", "p/dev/M2", "p/dev/SEC"]))
		for (const key of ["p/dev/M1", "p/dev/M2", "p/dev/SEC", "p/dev/ACL"]) expect(security.accessModes().get(key)).toBe("helper")
		expect(helper.get("p/dev/M2")).toBe("two\nlines")
		expect(readFileSync(file, "utf8")).toContain('keychainAccess: "helper"')

		const again = await vaultAccess({ ...config, keychainAccess: "helper" }, file, "helper", open("helper"), false)
		expect(again.moved).toEqual([])

		const back = await vaultAccess({ ...config, keychainAccess: "helper" }, file, "security", open("helper"), false)
		expect(back.moved).toEqual(expect.arrayContaining(["p/dev/M1", "p/dev/M2"]))
		expect(back.tooLong).toEqual(["p/dev/C"])
		expect(security.accessModes().get("p/dev/C")).toBe("helper")
		expect(security.accessModes().get("p/dev/M1")).toBe("security")
		expect(security.get("p/dev/M2")).toBe("two\nlines")
		expect(readFileSync(file, "utf8")).toContain('keychainAccess: "security"')
	})
})

describe("the vault with a store that asks for Touch ID itself", () => {
	it("doesn't prompt on its own and passes the request to the store once per read", () => {
		const seen: Array<{ keys: string[]; reason?: string }> = []
		let prompts = 0
		const store = {
			backend: "keychain" as const,
			access: "helper" as const,
			authenticates: true,
			get: () => undefined,
			set: () => undefined,
			delete: () => undefined,
			has: () => true,
			list: () => [],
			getMany: (keys: string[], auth?: { reason: string }) => {
				seen.push({ keys, reason: auth?.reason })
				return new Map(keys.map((key) => [key, `v-${key}`]))
			}
		}
		const config = parseConfig({ projects: {}, touchId: true })
		const vault = openVault(config, "run", {
			selection: { backend: "keychain", store },
			authenticate: () => {
				prompts++
				return { status: "ok" }
			},
			tty: () => undefined,
			parent: () => "test",
			cwd: () => "/work"
		})
		expect(vault.access).toBe("helper")
		expect([...vault.read(["a", "b", "a"])]).toEqual([["a", "v-a"], ["b", "v-b"]])
		expect(prompts).toBe(0)
		expect(seen).toEqual([{ keys: ["a", "b"], reason: "dotgen wants to read secrets (run)" }])
	})
})
