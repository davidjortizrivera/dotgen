// libsecret.ts
import { DotgenError } from "../errors.ts"
import { decodeValue, encodeValue } from "./encoding.ts"
import { service } from "./keychain.ts"
import type { CommandRunner, SecretStore } from "./types.ts"

const tool = "secret-tool"

// The Linux Secret Service (GNOME Keyring, KWallet) through `secret-tool`, which reads the secret from stdin.
export class LibsecretStore implements SecretStore {
	readonly backend = "libsecret"

	constructor(private readonly runner: CommandRunner) {}

	private attributes(key: string): string[] {
		return ["service", service, "account", key]
	}

	private fail(action: string, stderr: string): never {
		throw new DotgenError(`The secret service couldn't ${action}: ${stderr.trim().split("\n")[0] || "unknown error"}`, "vault_error")
	}

	get(key: string): string | undefined {
		const result = this.runner(tool, ["lookup", ...this.attributes(key)])
		if (result.status !== 0) {
			if (result.stderr.trim() === "") return undefined
			this.fail("read a secret", result.stderr)
		}
		return decodeValue(result.stdout)
	}

	has(key: string): boolean {
		return this.get(key) !== undefined
	}

	set(key: string, value: string) {
		const result = this.runner(tool, ["store", `--label=dotgen: ${key}`, ...this.attributes(key)], encodeValue(value))
		if (result.status !== 0) this.fail("store a secret", result.stderr)
	}

	delete(key: string) {
		const result = this.runner(tool, ["clear", ...this.attributes(key)])
		if (result.status !== 0 && result.stderr.trim() !== "") this.fail("delete a secret", result.stderr)
	}

	list(): string[] {
		const result = this.runner(tool, ["search", "--all", "service", service])
		if (result.status !== 0) return []
		const keys = [...result.stdout.matchAll(/^attribute\.account = (.*)$/gm)].map((match) => match[1]!)
		return [...new Set(keys)].sort()
	}
}
