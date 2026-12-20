// migrate.ts
import { projectEnvs } from "../config.ts"
import { SourceEditor, configObject, parseSource } from "../edit.ts"
import { flatten } from "../names.ts"
import type { Config } from "../schema.ts"
import { isSecret } from "../secrets.ts"
import type { Tree } from "../types.ts"
import { hasRef, secretRef } from "./ref.ts"
import type { Candidate, MigrationPlan } from "./types.ts"

interface Layer {
	name: string
	env: string
	path: string[]
	targets: Record<string, Tree>
}

// The layers that hold values: `shared.<env>` and each project's own `<env>`.
function layers(config: Config): Layer[] {
	const result: Layer[] = []
	for (const [env, targets] of Object.entries(config.shared ?? {})) result.push({ name: "shared", env, path: ["shared", env], targets })
	for (const [name, project] of Object.entries(config.projects)) {
		for (const env of projectEnvs(project)) {
			const targets = project[env]
			if (targets) result.push({ name, env, path: ["projects", name, env], targets })
		}
	}
	return result
}

function nest(path: string[], value: string): Tree {
	const [head, ...rest] = path
	return { [head!]: rest.length === 0 ? value : nest(rest, value) }
}

function put(tree: Tree, path: string[], value: string) {
	const [head, ...rest] = path
	if (rest.length === 0) {
		tree[head!] = value
		return
	}
	const next = tree[head!]
	if (typeof next === "object") put(next, rest, value)
	else tree[head!] = nest(rest, value)
}

// Every secret still written as plain text, and the config with a `secret("key")` in its place.
export function planMigration(config: Config, source: string): MigrationPlan {
	const candidates: Candidate[] = []
	const changes: Tree = {}
	let skipped = 0
	for (const layer of layers(config)) {
		for (const [target, tree] of Object.entries(layer.targets)) {
			for (const entry of flatten(tree, [target])) {
				const field = `${target}.${entry.path.join(".")}`
				if (hasRef(entry.value) || !isSecret(config, field, entry.name, entry.value)) continue
				if (typeof entry.value !== "string" || entry.value === "") {
					skipped++
					continue
				}
				const key = `${layer.name}/${layer.env}/${target}/${entry.name}`
				candidates.push({ key, layer: layer.name, env: layer.env, target, name: entry.name, path: [...layer.path, target, ...entry.path], value: entry.value })
				put(changes, [...layer.path, target, ...entry.path], secretRef(key))
			}
		}
	}
	if (candidates.length === 0) return { candidates, skipped, source }
	const editor = new SourceEditor(source)
	editor.merge(configObject(parseSource(source)), changes, [])
	return { candidates, skipped, source: editor.apply() }
}
