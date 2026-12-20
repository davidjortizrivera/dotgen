// touchid.ts
import { spawnSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { writeAtomic } from "../atomic.ts"
import { configDir } from "../config.ts"
import { packageRoot } from "../init.ts"
import type { Authenticator } from "./types.ts"

export function helperPath(): string {
	return join(packageRoot, "helper", "bin", "dotgen-auth")
}

export function helperState(platform: string = process.platform, path: string = helperPath()): "available" | "missing" | "unsupported" {
	if (platform !== "darwin") return "unsupported"
	return existsSync(path) ? "available" : "missing"
}

// Asks the person for Touch ID (or the Mac password) through the compiled helper. The helper exits
// 0 when authenticated, 1 when refused, 2 when the Mac can't ask.
export function helperAuthenticator(path: string = helperPath(), platform: string = process.platform): Authenticator {
	return (reason) => {
		const state = helperState(platform, path)
		if (state === "unsupported") return { status: "unavailable", message: "Touch ID is only available on macOS." }
		if (state === "missing") return { status: "unavailable", message: `The Touch ID helper isn't installed (${path}). Reinstall dotgen, or build it with \`bun run build:helper\`.` }
		const result = spawnSync(path, ["--reason", reason], { stdio: ["ignore", "ignore", "pipe"], encoding: "utf8" })
		if (result.error) return { status: "unavailable", message: "The Touch ID helper couldn't run." }
		if (result.status === 0) return { status: "ok" }
		if (result.status === 1) return { status: "denied", message: "Touch ID was refused or cancelled." }
		return { status: "unavailable", message: result.stderr.trim().split("\n")[0] || "Touch ID isn't available on this Mac." }
	}
}

function cachePath(): string {
	return join(configDir(), "touchid-cache.json")
}

// The cache belongs to a terminal: a process without a tty (an agent's shell) never gets or leaves one.
// Also needs a terminal on stdin: a process whose stdio is piped (an agent's shell inside the same
// terminal window still reports that window's tty) never counts as the person at the keyboard.
export function ttyName(stdinIsTty: boolean | undefined = process.stdin.isTTY): string | undefined {
	if (!stdinIsTty) return undefined
	const result = spawnSync("ps", ["-o", "tty=", "-p", String(process.pid)], { encoding: "utf8" })
	const name = result.stdout.trim()
	return name === "" || name.startsWith("?") ? undefined : name
}

export function cacheValid(tty: string | undefined, now: number): boolean {
	if (!tty || !existsSync(cachePath())) return false
	try {
		// A symlink or a file somebody else owns is not our cache.
		const stat = lstatSync(cachePath())
		if (!stat.isFile() || stat.uid !== process.getuid?.()) return false
		const data: unknown = JSON.parse(readFileSync(cachePath(), "utf8"))
		if (typeof data !== "object" || data === null) return false
		const entry: Record<string, unknown> = { ...data }
		return entry.tty === tty && typeof entry.until === "number" && entry.until > now
	} catch {
		return false
	}
}

export function cacheWrite(tty: string | undefined, now: number, ms: number) {
	if (!tty || ms <= 0) return
	mkdirSync(configDir(), { recursive: true, mode: 0o700 })
	writeAtomic(cachePath(), JSON.stringify({ tty, until: now + ms }), 0o600)
}
