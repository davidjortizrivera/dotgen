import { readFileSync } from "node:fs"
import { writeAtomic, writeAtomicThrough } from "./atomic.ts"
import { loadConfig } from "./config.ts"
import { DotgenError } from "./errors.ts"
import type { Config } from "./schema.ts"

// Writes `source` to `config.ts` with a backup in `config.ts.bak`, reloads the config, and passes it
// to `validate`. If anything fails, restores the previous one. Both writes are atomic (a crash never
// leaves a half-written config) and private (600). Returns whatever `validate` returns.
export async function saveConfig<T>(file: string, source: string, validate: (config: Config) => T): Promise<T> {
	const previous = readFileSync(file, "utf8")
	writeAtomic(`${file}.bak`, previous, 0o600)
	writeAtomicThrough(file, source, 0o600)
	try {
		return validate(await loadConfig(file))
	} catch (error) {
		writeAtomicThrough(file, previous, 0o600)
		const reason = error instanceof Error ? error.message : String(error)
		const code = error instanceof DotgenError ? error.code : "config_invalid"
		throw new DotgenError(`The edited config is invalid; the previous one was restored.\n${reason}`, code === "error" ? "config_invalid" : code)
	}
}
