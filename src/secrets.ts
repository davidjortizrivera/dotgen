// secrets.ts
import { DotgenError } from "./errors.ts"
import { flatten } from "./names.ts"
import { availableEnvs, resolveProject } from "./resolve.ts"
import type { Config } from "./schema.ts"
import type { Scalar } from "./types.ts"
import { hasRef } from "./vault/ref.ts"
import { isSensitive } from "./write.ts"

// `backend.cookie` matches `backend.cookie` and all of `backend.cookie.*`.
export function matchesField(field: string, patterns: string[]): boolean {
	return patterns.some((pattern) => field === pattern || field.startsWith(`${pattern}.`))
}

// Secret by the config's `secret` list, by name (PASSWORD, TOKEN, KEY…), or by value (a URL with credentials).
export function isSecret(config: Config, field: string, name: string, value?: Scalar): boolean {
	return matchesField(field, config.secret ?? []) || isSensitive(name, value)
}

export function mask(config: Config, field: string, name: string, value: Scalar): string {
	const text = String(value)
	if (hasRef(value)) return "set (in vault)"
	return isSecret(config, field, name, value) ? `set (${text.length} chars)` : JSON.stringify(text)
}

// Every secret value in the config, in every project and environment, for masking output as a last resort.
export function secretValues(config: Config): string[] {
	const values = new Set<string>()
	for (const [name, project] of Object.entries(config.projects)) {
		for (const env of availableEnvs(config, project)) {
			try {
				const resolved = resolveProject(config, name, env)
				for (const [target, tree] of Object.entries(resolved)) {
					for (const entry of flatten(tree, [target])) {
						if (!hasRef(entry.value) && isSecret(config, `${target}.${entry.path.join(".")}`, entry.name, entry.value)) values.add(String(entry.value))
					}
				}
			} catch (error) {
				if (!(error instanceof DotgenError)) throw error
			}
		}
	}
	return [...values]
}
