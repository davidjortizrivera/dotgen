// types.ts
import type { Config } from "../schema.ts"
import type { Vault } from "./vault.ts"

export type VaultBackend = "keychain" | "libsecret" | "file"

export type StoreBackend = Exclude<VaultBackend, "file">

// One namespace of secrets by key. Backends never log or print values.
export interface SecretStore {
	readonly backend: StoreBackend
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

export interface VaultStatus {
	vault: VaultBackend
	touchId: boolean
	touchIdCache: string | null
	helper: "available" | "missing" | "unsupported"
	secrets: number
	references: number
	missing: RefUse[]
	plain: number
	backup: boolean
}
