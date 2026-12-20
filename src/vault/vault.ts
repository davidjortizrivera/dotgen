// vault.ts
import { DotgenError } from "../errors.ts"
import type { Config } from "../schema.ts"
import type { Entry } from "../types.ts"
import { appendAudit, parentName } from "./audit.ts"
import { parseDuration } from "./duration.ts"
import { hasRef, refKeys, replaceRefs } from "./ref.ts"
import { runCommand } from "./runner.ts"
import { keychainStores, selectVault } from "./select.ts"
import { cacheValid, cacheWrite, helperAuthenticator, helperPath, ttyName } from "./touchid.ts"
import type { AuditEntry, KeychainAccess, KeychainStores, VaultBackend, VaultDeps, VaultFactory, VaultOptions } from "./types.ts"

export function defaultDeps(): VaultDeps {
	return {
		runner: runCommand,
		authenticate: helperAuthenticator(),
		tty: ttyName,
		parent: parentName,
		now: () => Date.now(),
		cwd: () => process.cwd()
	}
}

// Every read of a secret goes through here: Touch ID first (when on), then the store, then the read log.
export class Vault {
	private authenticated = false

	constructor(private readonly options: VaultOptions) {}

	get backend(): VaultBackend {
		return this.options.selection.backend
	}

	// How the keychain is reached: `security` or the helper; null where there's no keychain.
	get access(): KeychainAccess | null {
		return this.options.selection.store?.access ?? null
	}

	// Both ways into the keychain (for `dotgen vault access`).
	get stores(): KeychainStores {
		return this.options.deps.stores ?? keychainStores(this.options.deps.runner, helperPath(), this.options.touchId)
	}

	get touchId(): boolean {
		return this.options.touchId
	}

	get cache(): number {
		return this.options.cacheMs
	}

	has(key: string): boolean {
		return this.options.selection.store?.has(key) ?? false
	}

	keys(): string[] {
		return this.options.selection.store?.list() ?? []
	}

	private requireStore() {
		const { store } = this.options.selection
		if (!store) {
			throw new DotgenError("There are secret(…) references but this machine has no secure store (macOS Keychain or libsecret). Run it on the machine where they were stored.", "vault_unavailable")
		}
		return store
	}

	write(key: string, value: string) {
		this.requireStore().set(key, value)
	}

	// Touch ID once for a batch of reads or changes done outside `read` (moving items between access modes).
	authenticate(): { used: boolean; cached: boolean } {
		return this.gate()
	}

	private gate(): { used: boolean; cached: boolean } {
		const { touchId, cacheMs, deps, command } = this.options
		if (!touchId) return { used: false, cached: false }
		if (this.authenticated) return { used: true, cached: false }
		const tty = deps.tty()
		if (cacheValid(tty, deps.now())) {
			this.authenticated = true
			return { used: true, cached: true }
		}
		const result = deps.authenticate(`dotgen wants to read secrets (${command})`)
		if (result.status === "unavailable") {
			throw new DotgenError(`Touch ID is on in the config but isn't available, so no secret was read. ${result.message ?? ""}`.trim(), "touchid_unavailable")
		}
		if (result.status === "denied") throw new DotgenError("Touch ID was refused, so no secret was read.", "touchid_denied")
		cacheWrite(tty, deps.now(), cacheMs)
		this.authenticated = true
		return { used: true, cached: false }
	}

	record(keys: string[], touchId = false, cached = false) {
		const { deps, command } = this.options
		const time = new Date(deps.now()).toISOString()
		const cwd = deps.cwd()
		const parent = deps.parent()
		const entries: AuditEntry[] = keys.map((key) => ({ time, key, command, cwd, parent, touchId, cached }))
		appendAudit(entries)
	}

	read(keys: string[]): Map<string, string> {
		const unique = [...new Set(keys)]
		const values = new Map<string, string>()
		if (unique.length === 0) return values
		const store = this.requireStore()
		const missing: string[] = []
		let used: boolean
		let cached: boolean
		if (store.authenticates && store.getMany) {
			// The helper asks for Touch ID itself, once for the whole batch (and the items carry the requirement).
			used = this.options.touchId
			cached = false
			const found = store.getMany(unique, this.options.touchId ? { reason: `dotgen wants to read secrets (${this.options.command})` } : undefined)
			for (const key of unique) {
				const value = found.get(key)
				if (value === undefined) missing.push(key)
				else values.set(key, value)
			}
		} else {
			;({ used, cached } = this.gate())
			for (const key of unique) {
				const value = store.get(key)
				if (value === undefined) missing.push(key)
				else values.set(key, value)
			}
		}
		if (missing.length > 0) {
			throw new DotgenError(`Not in the ${this.backend} vault: ${missing.join(", ")}. Store them with \`dotgen set --secret\`.`, "secret_missing")
		}
		this.record(unique, used, cached)
		return values
	}

	// Entries with every reference replaced by its stored value.
	resolve(entries: Entry[]): Entry[] {
		const values = this.read(entries.flatMap((entry) => refKeys(entry.value)))
		return entries.map((entry) => {
			if (typeof entry.value !== "string" || !hasRef(entry.value)) return entry
			return { ...entry, value: replaceRefs(entry.value, (key) => values.get(key) ?? "") }
		})
	}
}

export function openVault(config: Config, command: string, overrides: Partial<VaultDeps> = {}): Vault {
	const deps = { ...defaultDeps(), ...overrides }
	const selection = deps.selection ?? selectVault(deps.runner, process.platform, process.env.DOTGEN_VAULT, { access: config.keychainAccess, touchId: config.touchId ?? false })
	return new Vault({
		selection,
		touchId: config.touchId ?? false,
		cacheMs: config.touchIdCache ? parseDuration(config.touchIdCache) : 0,
		command,
		deps
	})
}

export function resolveEntries(entries: Entry[], vault: Vault | undefined): Entry[] {
	if (!entries.some((entry) => hasRef(entry.value))) return entries
	if (!vault) throw new DotgenError("The config has secret(…) references but no vault was opened for them.", "vault_unavailable")
	return vault.resolve(entries)
}

export const defaultVault: VaultFactory = (config, command) => openVault(config, command)
