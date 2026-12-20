// types.ts
import type { Config } from "../schema.ts"
import type { Vault } from "./vault.ts"

export type VaultBackend = "keychain" | "libsecret" | "file"

export type StoreBackend = Exclude<VaultBackend, "file">

// How dotgen reaches the macOS keychain: through `security` (any app can too) or through the helper
// (the item's access list trusts only the helper).
export type KeychainAccess = "security" | "helper"

// What a store that asks for Touch ID itself needs to know.
export interface StoreAuth {
	reason: string
}

// One namespace of secrets by key. Backends never log or print values.
export interface SecretStore {
	readonly backend: StoreBackend
	readonly access?: KeychainAccess
	// The store asks for Touch ID itself (the helper does): the vault doesn't prompt before reading.
	readonly authenticates?: boolean
	getMany?(keys: string[], auth?: StoreAuth): Map<string, string>
	get(key: string): string | undefined
	set(key: string, value: string): void
	delete(key: string): void
	has(key: string): boolean
	list(): string[]
}

export interface CommandResult {
	status: number | null
	stdout: string
	stderr: string
	error?: Error
}

// Runs a program; `input` goes to its stdin, never to its arguments.
export type CommandRunner = (command: string, args: string[], input?: string) => CommandResult

export interface VaultSelection {
	backend: VaultBackend
	store?: SecretStore
}

export type AuthStatus = "ok" | "denied" | "unavailable"

export interface AuthResult {
	status: AuthStatus
	message?: string
}

export type Authenticator = (reason: string) => AuthResult

export interface AuditEntry {
	time: string
	key: string
	command: string
	cwd: string
	parent: string
	touchId: boolean
	cached: boolean
}

export interface VaultDeps {
	runner: CommandRunner
	authenticate: Authenticator
	tty: () => string | undefined
	parent: () => string
	now: () => number
	cwd: () => string
	selection?: VaultSelection
	// Both ways into the keychain, for `dotgen vault access`; tests inject fakes.
	stores?: KeychainStores
}

export interface KeychainStores {
	security: SecretStore & { accessModes(): Map<string, "security" | "helper" | "other">; fits(key: string, value: string): boolean }
	helper: SecretStore
}

export interface VaultOptions {
	selection: VaultSelection
	touchId: boolean
	cacheMs: number
	command: string
	deps: VaultDeps
}

export type VaultFactory = (config: Config, command: string) => Vault

export interface Candidate {
	key: string
	layer: string
	env: string
	target: string
	name: string
	path: string[]
	value: string
}

export interface MigrationPlan {
	candidates: Candidate[]
	skipped: number
	source: string
}

export interface MigrationEntry {
	key: string
	layer: string
	env: string
	target: string
	name: string
}

export interface MigrationResult {
	vault: VaultBackend
	dryRun: boolean
	migrated: MigrationEntry[]
	skipped: number
	backup?: string
}

export interface RefUse {
	key: string
	project: string
	env: string
	target: string
	variable: string
}

export interface AccessResult {
	access: KeychainAccess
	dryRun: boolean
	moved: string[]
	skipped: string[]
	// Too long for `security` (about 3.5 KB): they stay with the helper.
	tooLong: string[]
	configChanged: boolean
	backup?: string
}

export interface VaultStatus {
	vault: VaultBackend
	access: KeychainAccess | null
	// Items whose access list trusts something besides the helper (only counted in helper mode).
	exposed: number
	touchId: boolean
	touchIdCache: string | null
	helper: "available" | "missing" | "unsupported"
	secrets: number
	references: number
	missing: RefUse[]
	plain: number
	backup: boolean
}
