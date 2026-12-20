// audit.ts
import { spawnSync } from "node:child_process"
import { chmodSync, closeSync, constants, existsSync, mkdirSync, openSync, readFileSync, writeSync } from "node:fs"
import { basename, join } from "node:path"
import { configDir } from "../config.ts"
import { DotgenError } from "../errors.ts"
import type { AuditEntry } from "./types.ts"

export function auditPath(): string {
	return join(configDir(), "audit.log")
}

export function parentName(): string {
	const result = spawnSync("ps", ["-o", "comm=", "-p", String(process.ppid)], { encoding: "utf8" })
	const name = result.stdout.trim()
	return name === "" ? "unknown" : basename(name)
}

export function appendAudit(entries: AuditEntry[]) {
	if (entries.length === 0) return
	try {
		mkdirSync(configDir(), { recursive: true, mode: 0o700 })
		// O_NOFOLLOW: a symlink planted at audit.log is refused instead of written through.
		const descriptor = openSync(auditPath(), constants.O_WRONLY | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW, 0o600)
		try {
			writeSync(descriptor, entries.map((entry) => `${JSON.stringify(entry)}\n`).join(""))
		} finally {
			closeSync(descriptor)
		}
		chmodSync(auditPath(), 0o600)
	} catch {
		throw new DotgenError(`Couldn't write the read log (${auditPath()}), so no secret was read.`, "audit_failed")
	}
}

function isEntry(value: unknown): value is AuditEntry {
	if (typeof value !== "object" || value === null) return false
	const entry: Record<string, unknown> = { ...value }
	return typeof entry.time === "string" && typeof entry.key === "string" && typeof entry.command === "string"
}

export function readAudit(since?: number): AuditEntry[] {
	if (!existsSync(auditPath())) return []
	const entries: AuditEntry[] = []
	for (const line of readFileSync(auditPath(), "utf8").split("\n")) {
		if (line.trim() === "") continue
		try {
			const parsed: unknown = JSON.parse(line)
			if (isEntry(parsed) && (since === undefined || Date.parse(parsed.time) >= since)) entries.push(parsed)
		} catch {
			continue
		}
	}
	return entries
}
