import { existsSync, readFileSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { renderAccessor } from "./accessor.ts"
import { assertPaths, configPath, getProject } from "./config.ts"
import { assertNoConflicts, portConflicts, uniqueConflicts } from "./conflicts.ts"
import { collectVars, declarationsPath, projectRoot, renderDeclarations, tsconfigWarning, tsHeader } from "./declarations.ts"
import { DotgenError } from "./errors.ts"
import { flatten } from "./names.ts"
import { availableEnvs, resolveProject } from "./resolve.ts"
import type { Config, Target } from "./schema.ts"
import type { CheckIssue, CheckOptions, Entry, FileKind, GenerateOptions, GenerateReport } from "./types.ts"
import { maskRefs } from "./vault/ref.ts"
import { collectRefs } from "./vault/refs.ts"
import { resolveEntries } from "./vault/vault.ts"
import { envHeader, gitignoreWarning, renderEnvFile, writeGenerated } from "./write.ts"

export function envFilePath(root: string, target: Target, env: string): string {
	return resolve(root, target.dir, `.env.${env}`)
}

// `env.ts` goes next to the types file.
export function accessorPath(root: string, target: Target): string {
	return join(dirname(declarationsPath(root, target)), "env.ts")
}

// A target's typed files (the same for every environment).
function typedFiles(config: Config, name: string, targetName: string, target: Target, root: string) {
	const vars = collectVars(config, name, targetName)
	const files: Array<{ kind: FileKind; file: string; content: string }> = [
		{ kind: "declarations", file: declarationsPath(root, target), content: renderDeclarations({ vars, loader: target.loader }) }
	]
	if (target.accessor) {
		const content = renderAccessor({ vars, loader: target.loader, prefix: `projects.${name}.${targetName}` })
		files.push({ kind: "accessor", file: accessorPath(root, target), content })
	}
	return files
}

export function generateProject(config: Config, name: string, env: string, options: GenerateOptions): GenerateReport {
	const { force, dryRun, source, vault } = options
	const project = getProject(config, name)
	assertPaths(name, project)
	assertNoConflicts(config)

	const root = projectRoot(project.path)
	const values = resolveProject(config, name, env)
	const report: GenerateReport = { project: name, env, files: [], warnings: [], entries: {} }

	// Render everything first, so a failure doesn't leave a project half-written.
	const pending: Array<{ kind: FileKind; target: string; file: string; content: string }> = []
	for (const [targetName, target] of Object.entries(project.targets)) {
		const entries: Entry[] = flatten(values[targetName] ?? {}, [targetName])
		report.entries[targetName] = entries
		const file = envFilePath(root, target, env)
		pending.push({ kind: "env", target: targetName, file, content: renderEnvFile({ entries: resolveEntries(entries, vault), loader: target.loader, project: name, env, source }) })
		for (const typed of typedFiles(config, name, targetName, target, root)) pending.push({ ...typed, target: targetName })
	}

	const writeOptions = (kind: FileKind) => ({
		header: kind === "env" ? envHeader : tsHeader,
		mode: kind === "env" ? 0o600 : undefined,
		force
	})
	// Dry pass: if any existing file isn't dotgen's, none get written.
	for (const item of pending) writeGenerated(item.file, item.content, { ...writeOptions(item.kind), dryRun: true })

	for (const item of pending) {
		const isEnv = item.kind === "env"
		const result = writeGenerated(item.file, item.content, { ...writeOptions(item.kind), dryRun })
		report.files.push({ ...result, kind: item.kind, target: item.target })
		const warning = isEnv ? gitignoreWarning(item.file) : undefined
		if (warning) report.warnings.push(warning)
		if (item.kind === "declarations") {
			const tsconfig = tsconfigWarning(resolve(root, project.targets[item.target]!.dir), item.file)
			if (tsconfig) report.warnings.push(tsconfig)
		}
	}
	return report
}

function attempt(issues: CheckIssue[], context: CheckIssue, label: string, action: () => void) {
	try {
		action()
	} catch (error) {
		if (!(error instanceof DotgenError)) throw error
		issues.push({ ...context, message: `${label}: ${error.message}` })
	}
}

function error(code: string, message: string, rest: Partial<CheckIssue> = {}): CheckIssue {
	return { code, severity: "error", message, ...rest }
}

function warning(code: string, message: string, rest: Partial<CheckIssue> = {}): CheckIssue {
	return { code, severity: "warning", message, ...rest }
}

function sorted(items: string[]): string[] {
	return [...items].sort()
}

// What a target's variables are missing across environments, or typed differently in.
function variableIssues(config: Config, name: string, targetName: string): CheckIssue[] {
	const project = getProject(config, name)
	const envs = availableEnvs(config, project)
	if (envs.length < 2) return []
	const issues: CheckIssue[] = []
	for (const item of collectVars(config, name, targetName)) {
		const present = Object.keys(item.types)
		const missing = sorted(envs.filter((env) => !present.includes(env)))
		const context = { project: name, target: targetName, variable: item.name }
		if (missing.length > 0) {
			issues.push(warning("missing_variable", `${name} / ${targetName} / ${item.name}: has a value in ${sorted(present).join(", ")} but not in ${missing.join(", ")}.`, context))
		}
		if (new Set(Object.values(item.types)).size > 1) {
			const detail = sorted(present).map((env) => `${env}: ${item.types[env]}`).join(", ")
			issues.push(warning("type_mismatch", `${name} / ${targetName} / ${item.name}: has different types across environments (${detail}).`, context))
		}
	}
	return issues
}

// Validates everything without writing: names, values, conflicts, paths, stale generated files and missing variables.
// With `only`, just that project (conflicts across projects are still reported).
export function checkIssues(config: Config, options: CheckOptions = {}): CheckIssue[] {
	const { only, source = configPath(), has } = options
	const issues: CheckIssue[] = []
	if (only) getProject(config, only)
	for (const message of portConflicts(config)) issues.push(error("port_conflict", message))
	for (const message of uniqueConflicts(config)) issues.push(error("unique_conflict", message))
	for (const [name, project] of Object.entries(config.projects)) {
		if (only && name !== only) continue
		attempt(issues, error("path_missing", "", { project: name }), name, () => assertPaths(name, project))
		const root = projectRoot(project.path)
		for (const env of availableEnvs(config, project)) {
			const context = error("unsafe_value", "", { project: name, env })
			attempt(issues, context, `${name} / ${env}`, () => {
				const values = resolveProject(config, name, env)
				for (const [targetName, target] of Object.entries(project.targets)) {
					const { entries, hadRefs } = maskRefs(flatten(values[targetName] ?? {}, [targetName]))
					const content = renderEnvFile({ entries, loader: target.loader, project: name, env, source })
					const file = envFilePath(root, target, env)
					if (!hadRefs && existsSync(file) && readFileSync(file, "utf8").startsWith(envHeader) && readFileSync(file, "utf8") !== content) {
						issues.push(error("stale_env", `${file} is out of date: run \`dotgen ${name} ${env}\`.`, { project: name, env, target: targetName }))
					}
				}
			})
		}
		for (const [targetName, target] of Object.entries(project.targets)) {
			attempt(issues, error("config_invalid", "", { project: name, target: targetName }), `${name} / ${targetName}`, () => {
				for (const typed of typedFiles(config, name, targetName, target, root)) {
					if (!existsSync(typed.file)) issues.push(error("stale_types", `${typed.file} doesn't exist: run \`dotgen ${name} <env>\`.`, { project: name, target: targetName }))
					else if (readFileSync(typed.file, "utf8") !== typed.content) issues.push(error("stale_types", `${typed.file} is out of date.`, { project: name, target: targetName }))
				}
				issues.push(...variableIssues(config, name, targetName))
			})
		}
	}
	if (has) {
		for (const use of collectRefs(config, only)) {
			if (has(use.key)) continue
			const retry = `dotgen set --secret ${use.project} ${use.target} ${use.variable}${use.env === "development" ? "" : ` --env ${use.env}`}`
			issues.push(error("secret_missing", `${use.project} / ${use.target} / ${use.variable} (${use.env}): "${use.key}" isn't in the vault. Store it with \`${retry}\`.`, { project: use.project, env: use.env, target: use.target, variable: use.variable }))
		}
	}
	return issues
}

export function checkConfig(config: Config): string[] {
	return checkIssues(config)
		.filter((issue) => issue.severity === "error")
		.map((issue) => issue.message)
}
