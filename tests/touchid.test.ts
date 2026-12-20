// touchid.test.ts
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { helperAuthenticator, helperState } from "../src/vault/touchid.ts"

function fakeHelper(body: string): string {
	const file = join(mkdtempSync(join(tmpdir(), "dotgen-helper-")), "dotgen-auth")
	writeFileSync(file, `#!/bin/sh\n${body}\n`)
	chmodSync(file, 0o755)
	return file
}

describe("the Touch ID helper (a fake script)", () => {
	it("maps exit codes to ok, denied and unavailable", () => {
		expect(helperAuthenticator(fakeHelper("exit 0"), "darwin")("why")).toEqual({ status: "ok" })
		expect(helperAuthenticator(fakeHelper("exit 1"), "darwin")("why").status).toBe("denied")
		const unavailable = helperAuthenticator(fakeHelper('echo "no sensor" >&2; exit 2'), "darwin")("why")
		expect(unavailable).toEqual({ status: "unavailable", message: "no sensor" })
	})

	it("passes the reason as an argument", () => {
		const check = helperAuthenticator(fakeHelper('[ "$1" = "--reason" ] && [ "$2" = "because" ]'), "darwin")
		expect(check("because").status).toBe("ok")
	})

	it("says clearly when the binary is missing or the OS isn't macOS", () => {
		const missing = helperAuthenticator(join(tmpdir(), "does-not-exist"), "darwin")("why")
		expect(missing.status).toBe("unavailable")
		expect(missing.message).toContain("build:helper")
		expect(helperAuthenticator(fakeHelper("exit 0"), "linux")("why")).toEqual({ status: "unavailable", message: "Touch ID is only available on macOS." })
		expect(helperState("linux", "/x")).toBe("unsupported")
		expect(helperState("darwin", "/does/not/exist")).toBe("missing")
	})
})
