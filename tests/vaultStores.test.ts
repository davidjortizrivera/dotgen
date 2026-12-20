// vaultStores.test.ts
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { decodeValue, encodeValue } from "../src/vault/encoding.ts"
import { KeychainStore } from "../src/vault/keychain.ts"
import { LibsecretStore } from "../src/vault/libsecret.ts"
import { hasRef, maskRefs, refKeys, replaceRefs, secretRef } from "../src/vault/ref.ts"
import { runCommand } from "../src/vault/runner.ts"
import { selectVault } from "../src/vault/select.ts"
import { fakeRunner } from "./support/memoryStore.ts"

const secret = "Sup3r S3cret\"with\\quotes$and'more"

describe("encoding", () => {
	it("keeps printable ASCII and wraps anything else", () => {
		expect(encodeValue("plain value!")).toBe("plain value!")
		expect(encodeValue("two\nlines").startsWith("dotgen-b64:")).toBe(true)
		expect(encodeValue("ñandú").startsWith("dotgen-b64:")).toBe(true)
		for (const value of ["plain", "two\nlines", "ñandú", "dotgen-b64:literal", ""]) expect(decodeValue(encodeValue(value))).toBe(value)
	})
})

describe("references", () => {
	it("round-trips a key and rejects a bad one", () => {
		const ref = secretRef("myapp/development/backend/DB_PASSWORD")
		expect(refKeys(ref)).toEqual(["myapp/development/backend/DB_PASSWORD"])
		expect(hasRef(ref)).toBe(true)
		expect(hasRef("plain")).toBe(false)
		expect(() => secretRef("bad key")).toThrow(/letters, digits/)
		expect(() => secretRef("")).toThrow()
	})

	it("replaces references inside a longer string and masks them", () => {
		const text = `postgres://u:${secretRef("a/b")}@host/${secretRef("c")}`
		expect(replaceRefs(text, (key) => key.toUpperCase())).toBe("postgres://u:A/B@host/C")
		const { entries, hadRefs } = maskRefs([{ path: ["x"], name: "X", value: text }])
		expect(hadRefs).toBe(true)
		expect(entries[0]!.value).toBe("postgres://u:secret@host/secret")
	})
})

describe("keychain store (fake runner)", () => {
	it("hands the secret to security on stdin, never in argv", () => {
		const { runner, calls } = fakeRunner()
		new KeychainStore(runner).set("myapp/dev/X", secret)
		expect(calls.map((call) => call.args[0])).toEqual(["-i"])
		expect(calls[0]!.input).toContain("add-generic-password -U")
		expect(JSON.stringify(calls)).toContain("add-generic-password")
		const argv = calls.flatMap((call) => [call.command, ...call.args]).join(" ")
		expect(argv).not.toContain("Sup3r")
		expect(argv).not.toContain("S3cret")
	})

	it("reads with -w (the value comes back on stdout) and treats status 44 as missing", () => {
		const { runner, calls } = fakeRunner((call) => (call.args.includes("MISSING") ? { status: 44 } : { stdout: "value\n" }))
		const store = new KeychainStore(runner)
		expect(store.get("OK")).toBe("value")
		expect(store.get("MISSING")).toBeUndefined()
		expect(store.has("MISSING")).toBe(false)
		expect(calls[0]!.args).toEqual(["find-generic-password", "-s", "dotgen", "-a", "OK", "-w"])
	})

	it("reports a failure without the secret", () => {
		const { runner } = fakeRunner((call) => (call.args[0] === "-i" ? { status: 1, stderr: `boom ${secret}` } : {}))
		expect(() => new KeychainStore(runner).set("k", secret)).toThrow(/couldn't/)
		try {
			new KeychainStore(runner).set("k", secret)
		} catch (error) {
			expect(String(error)).not.toContain("S3cret")
		}
	})

	it("masks the encoded form of a secret too, and never deletes before writing", () => {
		const odd = "ñandú-s3cret"
		const { runner, calls } = fakeRunner((call) => (call.args[0] === "-i" ? { status: 1, stderr: `bad ${call.input}` } : {}))
		expect(() => new KeychainStore(runner).set("k", odd)).toThrow(/couldn't store/)
		try {
			new KeychainStore(runner).set("k", odd)
		} catch (error) {
			expect(String(error)).not.toContain(Buffer.from(odd).toString("base64"))
			expect(String(error)).not.toContain("s3cret")
		}
		expect(calls.some((call) => call.args[0] === "delete-generic-password")).toBe(false)
	})

	it("lists only dotgen's items", () => {
		const dump = `keychain: "x"\nattributes:\n    "acct"<blob>="a/one"\n    "svce"<blob>="dotgen"\nkeychain: "x"\nattributes:\n    "acct"<blob>="other"\n    "svce"<blob>="something"\nkeychain: "x"\nattributes:\n    "acct"<blob>="a/two"\n    "svce"<blob>="dotgen"\n`
		const { runner } = fakeRunner(() => ({ stdout: dump }))
		expect(new KeychainStore(runner).list()).toEqual(["a/one", "a/two"])
	})
})

describe("libsecret store (fake runner)", () => {
	it("stores through stdin and keeps the secret out of argv", () => {
		const { runner, calls } = fakeRunner()
		new LibsecretStore(runner).set("myapp/dev/X", secret)
		expect(calls[0]!.command).toBe("secret-tool")
		expect(calls[0]!.args.slice(0, 1)).toEqual(["store"])
		expect(calls[0]!.input).toBe(secret)
		expect(calls[0]!.args.join(" ")).not.toContain("Sup3r")
	})

	it("looks up, treats an empty failure as missing, and deletes", () => {
		const { runner, calls } = fakeRunner((call) => (call.args.includes("GONE") ? { status: 1 } : { stdout: "v" }))
		const store = new LibsecretStore(runner)
		expect(store.get("HERE")).toBe("v")
		expect(store.get("GONE")).toBeUndefined()
		store.delete("HERE")
		expect(calls.at(-1)!.args).toEqual(["clear", "service", "dotgen", "account", "HERE"])
	})

	it("lists the accounts and drops everything else secret-tool prints", () => {
		const out = "[/org/x/1]\nlabel = dotgen: a\nsecret = TopSecret\nattribute.account = a/one\nattribute.service = dotgen\n[/org/x/2]\nsecret = Other\nattribute.account = a/two\n"
		const { runner } = fakeRunner(() => ({ stdout: out }))
		expect(new LibsecretStore(runner).list()).toEqual(["a/one", "a/two"])
	})
})

describe("backend selection", () => {
	it("picks the platform's store and falls back to the file", () => {
		const { runner } = fakeRunner()
		expect(selectVault(runner, "darwin", undefined).backend).toBe("keychain")
		expect(selectVault(runner, "linux", undefined).backend).toBe("libsecret")
		expect(selectVault(runner, "win32", undefined)).toEqual({ backend: "file" })
		expect(selectVault(runner, "darwin", "file")).toEqual({ backend: "file" })
		const missing = fakeRunner(() => ({ status: null, error: new Error("ENOENT") })).runner
		expect(selectVault(missing, "linux", undefined)).toEqual({ backend: "file" })
	})
})

describe.skipIf(process.platform !== "darwin")("keychain store (a throwaway keychain)", () => {
	let dir: string
	let keychain: string
	let before: string

	const security = (...args: string[]) => spawnSync("/usr/bin/security", args, { encoding: "utf8" })

	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), "dotgen-kc-"))
		keychain = join(dir, "test.keychain-db")
		before = security("list-keychains", "-d", "user").stdout
		expect(security("create-keychain", "-p", "pw-test", keychain).status).toBe(0)
		expect(security("unlock-keychain", "-p", "pw-test", keychain).status).toBe(0)
		expect(security("set-keychain-settings", keychain).status).toBe(0)
		expect(security("show-keychain-info", keychain).stderr).toContain("no-timeout")
	})

	afterAll(() => {
		security("delete-keychain", keychain)
		rmSync(dir, { recursive: true, force: true })
		expect(security("list-keychains", "-d", "user").stdout).toBe(before)
	})

	it("stores, reads, updates, lists and deletes without touching the login keychain", () => {
		const store = new KeychainStore(runCommand, keychain)
		expect(store.has("p/dev/A")).toBe(false)
		store.set("p/dev/A", secret)
		expect(store.has("p/dev/A")).toBe(true)
		expect(store.get("p/dev/A")).toBe(secret)
		store.set("p/dev/A", "second")
		expect(store.get("p/dev/A")).toBe("second")
		store.set("p/dev/B", "line one\nline two ñ")
		expect(store.get("p/dev/B")).toBe("line one\nline two ñ")
		store.set("p/dev/C", "x".repeat(3000))
		expect(store.get("p/dev/C")).toBe("x".repeat(3000))
		expect(() => store.set("p/dev/D", "x".repeat(4000))).toThrow(/too long/)
		expect(store.list()).toEqual(["p/dev/A", "p/dev/B", "p/dev/C"])
		store.delete("p/dev/A")
		expect(store.get("p/dev/A")).toBeUndefined()
		store.delete("p/dev/A")
		expect(security("list-keychains", "-d", "user").stdout).toBe(before)
	})
})
