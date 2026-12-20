// commands.ts
import { existsSync, readFileSync } from "node:fs"
import { allConflicts } from "../conflicts.ts"
import { DotgenError } from "../errors.ts"
import { saveConfig } from "../save.ts"
import type { Config } from "../schema.ts"
import { tildePath } from "../write.ts"
import { readAudit } from "./audit.ts"
import { parseDuration } from "./duration.ts"
import { planMigration } from "./migrate.ts"
import { collectRefs } from "./refs.ts"
import { exposedCount } from "./access.ts"
import { helperState } from "./touchid.ts"
import type { AuditEntry, MigrationResult, VaultStatus } from "./types.ts"
import type { Vault } from "./vault.ts"

export function vaultStatus(config: Config, source: string, vault: Vault): VaultStatus {
	const uses = collectRefs(config)
	const missing = uses.filter((use) => !vault.has(use.key))
	return {
		vault: vault.backend,
		access: vault.access,
		exposed: exposedCount(vault),
		touchId: vault.touchId,
		touchIdCache: config.touchIdCache ?? null,
		helper: helperState(),
		secrets: vault.keys().length,
		references: new Set(uses.map((use) => use.key)).size,
		missing,
		plain: planMigration(config, readFileSync(source, "utf8")).candidates.length,
		backup: existsSync(`${source}.bak`)
	}
}

export function renderStatus(status: VaultStatus): string {
	const lines = [
		`vault      ${status.vault}${status.vault === "file" ? " (no secure store: secrets stay as plain text in the config)" : ""}`,
		...(status.access ? [`access     ${status.access === "helper" ? "helper (only dotgen's helper reads items without a macOS prompt)" : "security (any process can read them with `security find-generic-password`)"}`] : []),
		`touch id   ${status.touchId ? `on${status.touchIdCache ? `, cached ${status.touchIdCache}` : ""}` : "off"} (helper: ${status.helper})`,
		`stored     ${status.secrets} secret(s) in the vault`,
		`config     ${status.references} reference(s), ${status.plain} secret(s) still as plain text`
	]
	for (const use of status.missing) lines.push(`✗ missing: "${use.key}" (${use.project} / ${use.target} / ${use.variable}, ${use.env})`)
	if (status.exposed > 0) lines.push(`${status.exposed} item(s) can still be read with \`security\`: run \`dotgen vault access helper\` to lock them to the helper.`)
	if (status.plain > 0) lines.push("Run `dotgen vault migrate` to move the plain-text secrets into the vault.")
	if (status.backup && status.vault !== "file") lines.push("The config backup (config.ts.bak) may still hold old plain-text values: delete it once you've checked.")
	return lines.join("\n")
}

export async function vaultMigrate(config: Config, source: string, vault: Vault, dryRun: boolean): Promise<MigrationResult> {
	const plan = planMigration(config, readFileSync(source, "utf8"))
	const migrated = plan.candidates.map((candidate) => ({ key: candidate.key, layer: candidate.layer, env: candidate.env, target: candidate.target, name: candidate.name }))
	const result: MigrationResult = { vault: vault.backend, dryRun, migrated, skipped: plan.skipped }
	if (dryRun || plan.candidates.length === 0) return result
	if (vault.backend === "file") {
		throw new DotgenError("There is no secure store on this machine (macOS Keychain or libsecret), so there's nowhere to move the secrets.", "vault_unavailable")
	}
	for (const candidate of plan.candidates) vault.write(candidate.key, candidate.value)
	vault.record(plan.candidates.map((candidate) => candidate.key))
	await saveConfig(source, plan.source, (after) => {
		const problems = allConflicts(after)
		if (problems.length > 0) throw new DotgenError(problems.join("\n"), "conflict")
		const absent = collectRefs(after).filter((use) => !vault.has(use.key))
		if (absent.length > 0) throw new DotgenError(`Not in the vault after storing: ${absent.map((use) => use.key).join(", ")}.`, "secret_missing")
	})
	result.backup = `${source}.bak`
	return result
}

export function renderMigration(result: MigrationResult): string {
	if (result.migrated.length === 0) return result.skipped > 0 ? `Nothing to move (${result.skipped} secret(s) aren't text and stay in the config).` : "Nothing to move: no plain-text secrets in the config."
	const lines = result.migrated.map((item) => `  ${item.layer} / ${item.env} / ${item.target} / ${item.name}  →  ${item.key}`)
	const verb = result.dryRun ? "would move" : "moved"
	lines.unshift(`${verb} ${result.migrated.length} secret(s) to the ${result.vault} vault:`)
	if (result.dryRun) lines.push("(dry-run: nothing was written)")
	if (result.backup) lines.push(`Backup of the previous config: ${tildePath(result.backup)}. It still has the old plain-text values: delete it once you've checked.`)
	return lines.join("\n")
}

export function vaultLog(since: string | undefined, now: number): AuditEntry[] {
	return readAudit(since === undefined ? undefined : now - parseDuration(since))
}

export function renderLog(entries: AuditEntry[]): string {
	if (entries.length === 0) return "No secret reads logged."
	return entries
		.map((entry) => `${entry.time}  ${entry.command.padEnd(9)} ${entry.key}  ${entry.parent}  ${entry.cwd}${entry.touchId ? (entry.cached ? "  touch id (cached)" : "  touch id") : ""}`)
		.join("\n")
}
