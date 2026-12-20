// inspect.ts
import { createHash } from "node:crypto"
import { getProject } from "./config.ts"
import { valueAt } from "./conflicts.ts"
import { DotgenError } from "./errors.ts"
import { flatten } from "./names.ts"
import { projectPorts } from "./ports.ts"
import { availableEnvs, resolveLayers } from "./resolve.ts"
import { isSecret } from "./secrets.ts"
import type { Config, Project } from "./schema.ts"
import { hasRef } from "./vault/ref.ts"
import type { VaultBackend } from "./vault/types.ts"
import type { Entry, FoundVariable, GetResult, ListResult, Lookup, ProjectInfo, ResolvedLayers, Scalar, ScalarType, TargetInfo, VariableInfo, VariableSource } from "./types.ts"

export function typeOf(value: Scalar): ScalarType {
	if (typeof value === "number") return "number"
	return typeof value === "boolean" ? "boolean" : "string"
}

export function hashOf(value: string): string {
	return createHash("sha256").update(value).digest("hex").slice(0, 12)
}

export function assertTarget(name: string, project: Project, target: string) {
	if (project.targets[target]) return
	const known = Object.keys(project.targets).join(", ") || "(none)"
	throw new DotgenError(`Target "${target}" doesn't exist in ${name}. Targets: ${known}.`, "target_not_found")
}

function sourceOf(layers: ResolvedLayers, target: string, entry: Entry): VariableSource {
	const path = [target, ...entry.path]
	if (layers.own && valueAt(layers.own, path) !== undefined) return "project"
	if (layers.derived && valueAt(layers.derived, path) !== undefined) return "derived"
	return "shared"
}

function byName(a: VariableInfo, b: VariableInfo): number {
	return a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}

function targetInfo(config: Config, name: string, project: Project, targetName: string): TargetInfo {
	const target = project.targets[targetName]!
	const variables = new Map<string, VariableInfo>()
	const envs = availableEnvs(config, project)
	for (const env of envs) {
		const layers = resolveLayers(config, name, env)
		for (const entry of flatten(layers.merged[targetName] ?? {}, [targetName])) {
			const current = variables.get(entry.name) ?? { name: entry.name, path: entry.path, secret: false, environments: {} }
			const secret = isSecret(config, `${targetName}.${entry.path.join(".")}`, entry.name, entry.value)
			current.secret = current.secret || secret
			if (secret) current.stored = hasRef(entry.value) && current.stored !== "config" ? "vault" : "config"
			current.environments[env] = { hasValue: true, type: typeOf(entry.value), source: sourceOf(layers, targetName, entry) }
			variables.set(entry.name, current)
		}
	}
	const list = [...variables.values()].sort(byName)
	for (const item of list) {
		for (const env of envs) item.environments[env] ??= { hasValue: false }
	}
	return { name: targetName, dir: target.dir, loader: target.loader, variables: list }
}

function projectInfo(config: Config, name: string): ProjectInfo {
	const project = getProject(config, name)
	return {
		name,
		path: project.path,
		seed: project.seed ?? null,
		ports: projectPorts(config, name, project),
		environments: availableEnvs(config, project),
		targets: Object.keys(project.targets).map((targetName) => targetInfo(config, name, project, targetName))
	}
}

export function listProjects(config: Config, only: string | undefined, vault: VaultBackend): ListResult {
	if (only) getProject(config, only)
	const names = only ? [only] : Object.keys(config.projects)
	return { vault, projects: names.map((name) => projectInfo(config, name)) }
}

export function findVariable(config: Config, lookup: Lookup): FoundVariable | undefined {
	const { project: name, target, env, name: variable } = lookup
	const project = getProject(config, name)
	assertTarget(name, project, target)
	const layers = resolveLayers(config, name, env)
	const entry = flatten(layers.merged[target] ?? {}, [target]).find((item) => item.name === variable)
	if (!entry) return undefined
	return { entry, source: sourceOf(layers, target, entry), secret: isSecret(config, `${target}.${entry.path.join(".")}`, entry.name, entry.value) }
}

export function getVariable(config: Config, lookup: Lookup, reveal: boolean): GetResult {
	const found = findVariable(config, lookup)
	const base = { project: lookup.project, target: lookup.target, env: lookup.env, name: lookup.name }
	if (!found) {
		if (reveal) throw new DotgenError(`${lookup.name} isn't set in ${lookup.project} / ${lookup.target} / ${lookup.env}, so there's nothing to reveal.`, "variable_not_found")
		return { ...base, present: false }
	}
	if (reveal && found.secret) {
		throw new DotgenError(
			`${lookup.name} is a secret: dotgen never reveals secrets. Run \`dotgen get\` without --reveal for its metadata.`,
			"secret_value"
		)
	}
	const { entry, source, secret } = found
	if (hasRef(entry.value)) return { ...base, present: true, secret: true, type: "string", source, stored: "vault" }
	const text = String(entry.value)
	const result: GetResult = { ...base, present: true, secret, type: typeOf(entry.value), length: text.length, source }
	if (secret) result.stored = "config"
	if (!secret) result.hash = hashOf(text)
	if (reveal) result.value = entry.value
	return result
}
