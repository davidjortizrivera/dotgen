// keychain.ts
import { DotgenError } from "../errors.ts"
import { decodeValue, encodeValue } from "./encoding.ts"
import type { CommandRunner, SecretStore } from "./types.ts"

export const service = "dotgen"
const security = "/usr/bin/security"
const notFound = 44
const maxLine = 4000

function quote(text: string): string {
	return `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`
}

// The macOS login keychain through the built-in `security` tool. The secret reaches it on stdin
// (`security -i`), so it never shows up in a process list. `keychain` is only for tests.
export class KeychainStore implements SecretStore {
	readonly backend = "keychain"
	readonly access = "security"

	constructor(
		private readonly runner: CommandRunner,
		private readonly keychain?: string
	) {}

	private target(): string[] {
		return this.keychain ? [this.keychain] : []
	}

	private fail(action: string, stderr: string): never {
		throw new DotgenError(`The keychain couldn't ${action}: ${stderr.trim().split("\n")[0] || "unknown error"}`, "vault_error")
	}

	get(key: string): string | undefined {
		const result = this.runner(security, ["find-generic-password", "-s", service, "-a", key, "-w", ...this.target()])
		if (result.status === notFound) return undefined
		if (result.status !== 0) this.fail("read a secret", result.stderr)
		return decodeValue(result.stdout.replace(/\n$/, ""))
	}

	has(key: string): boolean {
		const result = this.runner(security, ["find-generic-password", "-s", service, "-a", key, ...this.target()])
		if (result.status === 0) return true
		if (result.status === notFound) return false
		return this.fail("look up a secret", result.stderr)
	}

	// `-U` updates in place: a failed write never loses the previous value, and the item keeps its access list.
	private addLine(key: string, encoded: string): string {
		return `add-generic-password -U -s ${quote(service)} -a ${quote(key)} -w ${quote(encoded)}${this.keychain ? ` ${quote(this.keychain)}` : ""}\n`
	}

	// Whether `security -i` can take this secret (it reads one line of at most 4096 bytes).
	fits(key: string, value: string): boolean {
		return this.addLine(key, encodeValue(value)).length <= maxLine
	}

	set(key: string, value: string) {
		const encoded = encodeValue(value)
		const line = this.addLine(key, encoded)
		if (line.length > maxLine) throw new DotgenError("That secret is too long for the macOS keychain tool (about 3.5 KB; `security -i` reads one line of at most 4096 bytes). Keep it in a file and reference its path instead.", "value_too_long")
		const result = this.runner(security, ["-i"], line)
		if (result.status !== 0 || /returned \d+/.test(`${result.stdout}${result.stderr}`)) {
			const text = `${result.stderr}${result.stdout}`
			this.fail("store a secret", [value, encoded].filter((secret) => secret !== "").reduce((masked, secret) => masked.replaceAll(secret, "***"), text))
		}
	}

	delete(key: string) {
		const result = this.runner(security, ["delete-generic-password", "-s", service, "-a", key, ...this.target()])
		if (result.status !== 0 && result.status !== notFound) this.fail("delete a secret", result.stderr)
	}

	list(): string[] {
		const result = this.runner(security, ["dump-keychain", ...this.target()])
		if (result.status !== 0) this.fail("list the secrets", result.stderr)
		const keys: string[] = []
		for (const block of result.stdout.split(/^keychain:/m)) {
			if (!block.includes(`"svce"<blob>=${quote(service)}`)) continue
			const account = /"acct"<blob>="((?:[^"\\]|\\.)*)"/.exec(block)?.[1]
			if (account) keys.push(account)
		}
		return keys.sort()
	}

	// Who each item's access list trusts, from `dump-keychain -a` (it lists attributes and ACLs, never values,
	// so it asks for no authorization). `helper`: only dotgen-auth. `security`: the built-in tool is trusted.
	accessModes(): Map<string, "security" | "helper" | "other"> {
		const result = this.runner(security, ["dump-keychain", "-a", ...this.target()])
		if (result.status !== 0) this.fail("inspect the access lists", result.stderr)
		const modes = new Map<string, "security" | "helper" | "other">()
		for (const block of result.stdout.split(/^keychain:/m)) {
			if (!block.includes(`"svce"<blob>=${quote(service)}`)) continue
			const account = /"acct"<blob>="((?:[^"\\]|\\.)*)"/.exec(block)?.[1]
			if (!account) continue
			const apps = [...block.matchAll(/^\s+\d+: (.+?) \(/gm)].map((match) => match[1]!)
			if (apps.some((app) => app === security)) modes.set(account, "security")
			else if (apps.length > 0 && apps.every((app) => app.endsWith("/dotgen-auth"))) modes.set(account, "helper")
			else modes.set(account, "other")
		}
		return modes
	}
}
