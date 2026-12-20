// refs.ts
import { DotgenError } from "../errors.ts"
import { flatten } from "../names.ts"
import { availableEnvs, resolveProject } from "../resolve.ts"
import type { Config } from "../schema.ts"
import { refKeys } from "./ref.ts"
import type { RefUse } from "./types.ts"

// Every `secret("key")` the config produces, per project, environment and target (never any value).
export function collectRefs(config: Config, only?: string): RefUse[] {
	const uses: RefUse[] = []
	for (const [project, definition] of Object.entries(config.projects)) {
		if (only && project !== only) continue
		for (const env of availableEnvs(config, definition)) {
			try {
				for (const [target, tree] of Object.entries(resolveProject(config, project, env))) {
					for (const entry of flatten(tree, [target])) {
						for (const key of refKeys(entry.value)) uses.push({ key, project, env, target, variable: entry.name })
					}
				}
			} catch (error) {
				if (!(error instanceof DotgenError)) throw error
			}
		}
	}
	return uses
}
