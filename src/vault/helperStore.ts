// helperStore.ts
import { DotgenError } from "../errors.ts"
import { decodeValue, encodeValue } from "./encoding.ts"
import type { CommandResult, CommandRunner, SecretStore, StoreAuth } from "./types.ts"

// The helper's exit codes (helper/dotgen-auth.swift).
const exit = { refused: 1, unavailable: 2, notFound: 3, denied: 5 } as const

export interface HelperOptions {
	// Items are stored with a Touch ID marker, so the helper asks for it on every read even if the caller doesn't.
	touchId?: boolean
	// A throwaway keychain, for tests.
	keychain?: string
	// Tests only: makes the helper fail instead of showing a macOS authorization prompt.
	noPrompt?: boolean
}

// The macOS login keychain through the Swift helper instead of `security`. The helper creates each item
// with an access list that trusts only itself, so `security find-generic-password -w` and other apps get
// a macOS authorization prompt instead of the value. The helper also asks for Touch ID itself.
export class KeychainHelperStore implements SecretStore {
	readonly backend = "keychain"
	readonly access = "helper"
	readonly authenticates = true

	constructor(
		private readonly runner: CommandRunner,
		private readonly helper: string,
		private readonly options: HelperOptions = {}
	) {}

	private run(action: string, extra: string[], input?: string, auth?: StoreAuth): CommandResult {
		const args = ["keychain", action, ...extra]
		if (this.options.keychain) args.push("--keychain", this.options.keychain)
		if (this.options.noPrompt) args.push("--no-prompt")
		if (auth) args.push("--touch-id", "--reason", auth.reason)
		const result = this.runner(this.helper, args, input)
		if (result.error) {
			throw new DotgenError(`The dotgen helper couldn't run (${this.helper}). Reinstall dotgen, or build it with \`bun run build:helper\`, or set keychainAccess back to "security".`, "vault_unavailable")
		}
		return result
	}

	private fail(action: string, result: CommandResult): never {
		const detail = result.stderr.trim().split("\n")[0] || "unknown error"
		if (result.status === exit.refused) throw new DotgenError("Touch ID was refused, so no secret was read.", "touchid_denied")
		if (result.status === exit.unavailable) throw new DotgenError(`Touch ID is on in the config but isn't available, so no secret was read. ${detail}`.trim(), "touchid_unavailable")
		if (result.status === exit.denied) {
			throw new DotgenError(
				`macOS didn't let dotgen ${action}. If you've just updated dotgen, choose "Always Allow" in the macOS prompt; if the item was stored with \`security\`, run \`dotgen vault access helper\` to move it. (${detail})`,
				"vault_access_denied"
			)
		}
		throw new DotgenError(`The keychain couldn't ${action}: ${detail}`, "vault_error")
	}

	private parse(result: CommandResult): unknown {
		try {
			return JSON.parse(result.stdout)
		} catch {
			throw new DotgenError("The dotgen helper answered something that isn't JSON. Reinstall dotgen, or rebuild the helper with `bun run build:helper`.", "vault_error")
		}
	}

	getMany(keys: string[], auth?: StoreAuth): Map<string, string> {
		const found = new Map<string, string>()
		if (keys.length === 0) return found
		const result = this.run("read", keys.flatMap((key) => ["--key", key]), undefined, auth)
		if (result.status !== 0) this.fail("read a secret", result)
		const parsed = this.parse(result)
		if (typeof parsed !== "object" || parsed === null) return found
		for (const [key, value] of Object.entries(parsed)) if (typeof value === "string") found.set(key, decodeValue(value))
		return found
	}

	get(key: string): string | undefined {
		return this.getMany([key]).get(key)
	}

	has(key: string): boolean {
		const result = this.run("has", ["--key", key])
		if (result.status === 0) return true
		if (result.status === exit.notFound) return false
		return this.fail("look up a secret", result)
	}

	set(key: string, value: string) {
		// With Touch ID on, the helper marks the item (so it asks on every later read) and asks now if it exists.
		const result = this.run("store", ["--key", key], encodeValue(value), this.options.touchId ? { reason: "dotgen wants to change a secret" } : undefined)
		if (result.status !== 0) this.fail("store a secret", result)
	}

	delete(key: string) {
		const result = this.run("delete", ["--key", key])
		if (result.status !== 0 && result.status !== exit.notFound) this.fail("delete a secret", result)
	}

	list(): string[] {
		const result = this.run("list", [])
		if (result.status !== 0) this.fail("list the secrets", result)
		const parsed = this.parse(result)
		return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string").sort() : []
	}
}
