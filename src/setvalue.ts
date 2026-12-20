// setvalue.ts
import { getProject } from "./config.ts"
import { allConflicts } from "./conflicts.ts"
import { DotgenError } from "./errors.ts"
import { configObject, parseSource, SourceEditor } from "./edit.ts"
import { assertTarget, findVariable, typeOf } from "./inspect.ts"
import { flatten, toEnvName } from "./names.ts"
import { availableEnvs, resolveProject } from "./resolve.ts"
import { isSecret, matchesField } from "./secrets.ts"
import type { Config } from "./schema.ts"
import { maskRefs, refKeys, secretRef } from "./vault/ref.ts"
import type { Lookup, Scalar, ScalarType, SetOptions, SetPlan, SetResult, Tree } from "./types.ts"
import { isSensitive, renderEnvFile } from "./write.ts"

const numeric = /^-?\d+(\.\d+)?$/

export function parseValue(raw: string, name: string, existing?: ScalarType): Scalar {
	if (existing === "number") {
		if (!numeric.test(raw)) throw new DotgenError(`${name} is a number: the value must be numeric.`, "invalid_value")
		return Number(raw)
	}
	if (existing === "boolean") {
		if (raw !== "true" && raw !== "false") throw new DotgenError(`${name} is a boolean: the value must be true or false.`, "invalid_value")
		return raw === "true"
	}
	if (existing === "string") return raw
	if (raw === "true" || raw === "false") return raw === "true"
	return numeric.test(raw) && String(Number(raw)) === raw ? Number(raw) : raw
}

function camel(word: string): string {
	return word
		.toLowerCase()
		.split("_")
		.map((part, index) => (index === 0 ? part : part.charAt(0).toUpperCase() + part.slice(1)))
		.join("")
}

// A new variable: `a.b` is a nested path, `VITE_X` in a vite target goes under `vite`, anything else is one camelCase key.
export function newPath(name: string, loader: string): string[] {
	const path = name.includes(".")
		? name.split(".")
		: loader === "vite" && name.startsWith("VITE_")
			? ["vite", camel(name.slice(5))]
			: [camel(name)]
	if (!name.includes(".") && toEnvName(path) !== name) {
		throw new DotgenError(`Can't derive a config path for ${name}: write it as a dotted path (e.g. database.port).`, "invalid_name")
	}
	return path
}

function nest(path: string[], value: Scalar): Tree {
	const [head, ...rest] = path
	return { [head!]: rest.length === 0 ? value : nest(rest, value) }
}

export async function planSet(config: Config, source: string, options: SetOptions): Promise<SetPlan> {
	const { project: projectName, target, env, secret } = options
	const project = getProject(config, projectName)
	assertTarget(projectName, project, target)
	if (!availableEnvs(config, project).includes(env)) {
		throw new DotgenError(`Environment "${env}" doesn't exist for ${projectName}. Environments: ${availableEnvs(config, project).join(", ") || "(none)"}.`, "env_not_found")
	}

	const wanted = options.name.includes(".") ? toEnvName(options.name.split(".")) : options.name
	const found = findVariable(config, { ...options, name: wanted })
	const path = found ? found.entry.path : newPath(options.name, project.targets[target]!.loader)
	const name = found ? found.entry.name : toEnvName(path)
	const field = `${target}.${path.join(".")}`

	const secretVariable = isSecret(config, field, name, found?.entry.value)
	const retry = `dotgen set --secret ${projectName} ${target} ${name}${env === "development" ? "" : ` --env ${env}`}`
	if (!secret && secretVariable) {
		throw new DotgenError(`${name} is a secret, so dotgen won't take its value as an argument. Ask the user to run \`${retry}\` in their terminal.`, "secret_variable")
	}

	let raw = options.value
	if (secret) {
		raw = await options.ask?.()
		if (raw === undefined || raw === "") throw new DotgenError("No value entered; nothing changed.", "cancelled")
	}
	if (raw === undefined) throw new DotgenError("Missing value.", "usage")

	const useVault = secret && options.backend !== undefined && options.backend !== "file"
	let storeWrite: SetPlan["storeWrite"]
	let value: Scalar
	if (useVault) {
		const [current] = found?.source === "project" ? refKeys(found.entry.value) : []
		const key = current ?? `${projectName}/${env}/${target}/${name}`
		storeWrite = { key, value: raw }
		value = secretRef(key)
	} else {
		value = parseValue(raw, name, found ? typeOf(found.entry.value) : undefined)
	}
	if (!secret && isSensitive(name, value)) {
		throw new DotgenError(`The value looks like a credential, so it can't be passed as an argument. Ask the user to run \`${retry}\` in their terminal.`, "secret_variable")
	}

	const text = storeWrite ? raw : String(value)
	const result: SetResult = {
		project: projectName,
		target,
		env,
		name,
		secret,
		type: typeOf(value),
		length: text.length,
		changed: true,
		created: !found,
		dryRun: options.dryRun,
		next: `dotgen ${projectName} ${env}`
	}
	if (storeWrite) {
		result.vault = options.backend
		result.key = storeWrite.key
		result.type = "string"
	}
	if (!secret) result.value = value
	if (!storeWrite && found && found.entry.value === value) return { source, result: { ...result, changed: false } }

	const editor = new SourceEditor(source)
	const root = configObject(parseSource(source))
	editor.merge(root, { projects: { [projectName]: { [env]: { [target]: nest(path, value) } } } }, [])
	if (secret && !secretVariable && !matchesField(field, config.secret ?? [])) editor.appendStrings(root, "secret", [field])
	return { source: editor.apply(), result, storeWrite }
}

// What the saved config must satisfy: no conflicts, and the written value is safe for the target's loader.
export function validateSet(options: Lookup) {
	return (config: Config) => {
		const problems = allConflicts(config)
		if (problems.length > 0) throw new DotgenError(problems.join("\n"), "conflict")
		const { project: name, target, env } = options
		const loader = getProject(config, name).targets[target]!.loader
		const { entries } = maskRefs(flatten(resolveProject(config, name, env)[target] ?? {}, [target]))
		renderEnvFile({ entries, loader, project: name, env, source: "" })
	}
}
