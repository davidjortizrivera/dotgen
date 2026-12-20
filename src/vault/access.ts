// access.ts
import { readFileSync } from "node:fs"
import { SourceEditor, configObject, parseSource } from "../edit.ts"
import { DotgenError } from "../errors.ts"
import { saveConfig } from "../save.ts"
import type { Config } from "../schema.ts"
import { helperState } from "./touchid.ts"
import type { AccessResult, KeychainAccess } from "./types.ts"
import type { Vault } from "./vault.ts"

// Items in the keychain that something besides the helper can read without a prompt (helper mode only).
export function exposedCount(vault: Vault): number {
	if (vault.access !== "helper") return 0
	try {
		return [...vault.stores.security.accessModes().values()].filter((mode) => mode !== "helper").length
	} catch (error) {
		if (error instanceof DotgenError) return 0
		throw error
	}
}

// Moves every item between the two ways into the keychain and records the choice in the config. An item's
// access list is fixed when it's created, so moving means reading it, deleting it with the tool that owns
// it and adding it again with the other one.
export async function vaultAccess(config: Config, source: string, mode: KeychainAccess, vault: Vault, dryRun: boolean): Promise<AccessResult> {
	if (vault.backend !== "keychain") {
		throw new DotgenError("keychainAccess only applies to the macOS Keychain; there is none on this machine.", "vault_unavailable")
	}
	if (mode === "helper" && helperState() !== "available") {
		throw new DotgenError("The dotgen helper isn't installed, so items can't be locked to it. Reinstall dotgen, or build it with `bun run build:helper`.", "vault_unavailable")
	}
	const { security, helper } = vault.stores
	const modes = security.accessModes()
	const moving = [...modes].filter(([, current]) => current !== mode && current !== "other").map(([account]) => account)
	const skipped = [...modes].filter(([, current]) => current === "other").map(([account]) => account)
	const result: AccessResult = { access: mode, dryRun, moved: moving, skipped, tooLong: [], configChanged: config.keychainAccess !== mode }
	if (dryRun) return result

	if (moving.length > 0) {
		const values = new Map<string, string>()
		if (mode === "helper") {
			vault.authenticate()
			for (const account of moving) {
				const value = security.get(account)
				if (value !== undefined) values.set(account, value)
			}
		} else {
			const auth = vault.touchId ? { reason: "dotgen wants to move secrets out of the helper" } : undefined
			for (const [account, value] of helper.getMany!(moving, auth)) {
				if (security.fits(account, value)) values.set(account, value)
				else result.tooLong.push(account)
			}
			result.moved = result.moved.filter((account) => !result.tooLong.includes(account))
		}
		const [from, to] = mode === "helper" ? [security, helper] : [helper, security]
		for (const [account, value] of values) {
			from.delete(account)
			try {
				to.set(account, value)
			} catch (error) {
				from.set(account, value)
				throw error
			}
		}
		vault.record([...values.keys()])
		const after = security.accessModes()
		const wrong = [...values.keys()].filter((account) => after.get(account) !== mode)
		if (wrong.length > 0) throw new DotgenError(`These items didn't end up with ${mode} access: ${wrong.join(", ")}.`, "vault_error")
	}

	if (result.configChanged) {
		const editor = new SourceEditor(readFileSync(source, "utf8"))
		editor.merge(configObject(parseSource(editor.source)), { keychainAccess: mode }, [])
		await saveConfig(source, editor.apply(), () => undefined)
		result.backup = `${source}.bak`
	}
	return result
}

export function renderAccess(result: AccessResult): string {
	const verb = result.dryRun ? "would move" : "moved"
	const lines = [`${verb} ${result.moved.length} item(s) to ${result.access} access${result.dryRun ? " (dry-run: nothing was written)" : ""}.`]
	for (const account of result.moved) lines.push(`  ${account}`)
	if (result.skipped.length > 0) lines.push(`left alone (their access list trusts something else): ${result.skipped.join(", ")}`)
	if (result.tooLong.length > 0) lines.push(`kept with the helper (too long for \`security\`, about 3.5 KB): ${result.tooLong.join(", ")}`)
	if (!result.dryRun && result.configChanged) lines.push(`config: keychainAccess: "${result.access}"`)
	if (!result.dryRun && result.access === "helper") lines.push('macOS may ask once to let a new dotgen version read an item: choose "Always Allow".')
	return lines.join("\n")
}
