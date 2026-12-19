// agent.ts
import { readFileSync } from "node:fs"
import { configPath, getProject, loadConfig } from "./config.ts"
import { DotgenError } from "./errors.ts"
import { checkIssues } from "./generate.ts"
import { permissionWarning } from "./init.ts"
import { getVariable, listProjects } from "./inspect.ts"
import { redactSecrets } from "./redact.ts"
import { secretValues } from "./secrets.ts"
import { saveConfig } from "./save.ts"
import { planSet, validateSet } from "./setvalue.ts"
import { findShareCandidates } from "./share.ts"
import { defaultSkillDir, installSkill, skillText } from "./skill.ts"
import type { AgentFlags, CheckIssue, CheckResult, GetResult, ListResult, ProjectInfo, SetResult } from "./types.ts"
import { tildePath } from "./write.ts"

export const agentCommands = ["list", "get", "set", "check", "skill"]

function table(rows: string[][]): string[] {
	const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)))
	return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column]!)).join("  ").trimEnd())
}

function renderProject(project: ProjectInfo): string[] {
	const ports = Object.entries(project.ports).map(([key, port]) => `${key} ${port}`)
	const lines = [`${project.name}  ${project.path}`, `  environments: ${project.environments.join(", ") || "(none)"}`, `  ports: ${ports.join(", ") || "(none)"}`]
	for (const target of project.targets) {
		lines.push(`  ${target.name} (${target.dir}, ${target.loader})`)
		const rows = target.variables.map((item) => {
			const envs = Object.entries(item.environments)
			const withValue = envs.filter(([, info]) => info.hasValue)
			const types = [...new Set(withValue.map(([, info]) => info.type))].join("/")
			const sources = [...new Set(withValue.map(([, info]) => info.source))].join("/")
			const missing = envs.filter(([, info]) => !info.hasValue).map(([env]) => env)
			return [item.name, types, item.secret ? "secret" : "", sources, withValue.map(([env]) => env).join(","), missing.length > 0 ? `missing: ${missing.join(",")}` : ""]
		})
		if (rows.length > 0) lines.push(...table(rows).map((line) => `    ${line}`))
	}
	return lines
}

export function renderList(result: ListResult): string {
	if (result.projects.length === 0) return "No projects in the config."
	return result.projects.map((project) => renderProject(project).join("\n")).join("\n\n")
}

export function renderGet(result: GetResult): string {
	const where = `${result.project} / ${result.target} / ${result.env}`
	if (!result.present) return `${result.name} isn't set in ${where}.`
	const lines = [
		`${result.name} (${where})`,
		`  type    ${result.type}`,
		`  secret  ${result.secret ? "yes" : "no"}`,
		`  source  ${result.source}`,
		`  length  ${result.length}`,
	]
	if (result.hash) lines.push(`  sha256  ${result.hash} (first 12 hex)`)
	if (result.value !== undefined) lines.push(`  value   ${JSON.stringify(result.value)}`)
	return lines.join("\n")
}

export function renderSet(result: SetResult): string {
	const where = `${result.project} / ${result.target} / ${result.env}`
	const what = result.secret ? `${result.length} chars` : JSON.stringify(result.value)
	const verb = result.dryRun ? "would set" : result.changed ? (result.created ? "added" : "updated") : "unchanged:"
	const lines = [`${verb} ${result.name} = ${what}  (${where})`]
	if (result.dryRun) lines.push("(dry-run: nothing was written)")
	else if (result.changed) lines.push(`Run \`${result.next}\` to regenerate the files.`)
	return lines.join("\n")
}

export function summarize(issues: CheckIssue[]): CheckResult {
	const errors = issues.filter((issue) => issue.severity === "error").length
	return { ok: errors === 0, errors, warnings: issues.length - errors, issues }
}

function usageError(text: string): never {
	throw new DotgenError(`Usage: ${text}`, "usage")
}

async function askSecret(message: string, command: string): Promise<string | undefined> {
	if (!process.stdin.isTTY || !process.stdout.isTTY) {
		throw new DotgenError(
			`Secrets can only be typed by a person at a terminal: dotgen won't read them from arguments, pipes, or environment variables. Ask the user to run \`${command}\` themselves.`,
			"no_tty"
		)
	}
	const { isCancel, password } = await import("@clack/prompts")
	const value = await password({ message, mask: "•" })
	return isCancel(value) ? undefined : value
}

export async function runAgentCommand(command: string, rest: string[], flags: AgentFlags): Promise<number> {
	let secrets: string[] = []
	const out = (text: string) => console.log(redactSecrets(text, secrets))
	const err = (text: string) => console.error(redactSecrets(text, secrets))
	const print = (data: unknown, human: string) => out(flags.json ? JSON.stringify(data, null, 2) : human)

	try {
		if (command === "skill") {
			const [action, ...extra] = rest
			if (action !== "install" || extra.length > 0) usageError("dotgen skill install [--print] [--to <dir>]")
			if (flags.print) {
				out(skillText().trimEnd())
				return 0
			}
			const dir = flags.to ?? defaultSkillDir()
			const { file, status } = installSkill(dir)
			print({ file, status }, `${status}  ${tildePath(file)}`)
			return 0
		}

		const source = configPath()
		const config = await loadConfig(source)
		secrets = secretValues(config)
		const warning = flags.json ? undefined : permissionWarning(source)
		if (warning) err(`⚠ ${warning}`)

		if (command === "list") {
			if (rest.length > 1) usageError("dotgen list [project] [--json]")
			const result = listProjects(config, rest[0])
			print(result, renderList(result))
			return 0
		}

		if (command === "check") {
			if (rest.length > 1) usageError("dotgen check [project] [--json]")
			const issues = checkIssues(config, { only: rest[0], source })
			const repeated = rest[0] ? 0 : findShareCandidates(config).length
			if (repeated > 0) {
				issues.push({ code: "repeated_value", severity: "warning", message: `${repeated} value(s) repeated across projects or equal to shared: review them with \`dotgen share\`.` })
			}
			const result = summarize(issues)
			if (flags.json) out(JSON.stringify(result, null, 2))
			else {
				for (const issue of issues) err(`${issue.severity === "error" ? "✗" : "⚠"} ${issue.message}`)
				if (result.ok) out("Config is valid.")
			}
			return result.ok ? 0 : 1
		}

		if (command === "get") {
			const [project, target, name, ...extra] = rest
			if (!project || !target || !name || extra.length > 0) usageError("dotgen get <project> <target> <NAME> [--env <env>] [--reveal] [--json]")
			const result = getVariable(config, { project, target, name, env: flags.env }, flags.reveal)
			print(result, renderGet(result))
			return 0
		}

		if (command === "set") {
			const [project, target, name, value, ...extra] = rest
			if (!project || !target || !name || extra.length > 0) usageError("dotgen set <project> <target> <NAME> <value> | dotgen set --secret <project> <target> <NAME>")
			if (flags.secret && value !== undefined) {
				throw new DotgenError("--secret doesn't take the value as an argument: dotgen asks for it in the terminal.", "secret_argument")
			}
			if (!flags.secret && value === undefined) usageError("dotgen set <project> <target> <NAME> <value>")
			const retry = `dotgen set --secret ${project} ${target} ${name}${flags.env === "development" ? "" : ` --env ${flags.env}`}`
			const ask = async () => (flags.askSecret ? flags.askSecret(`Value for ${name} (hidden)`) : askSecret(`Value for ${name} (hidden)`, retry))
			const plan = await planSet(config, readFileSync(source, "utf8"), { project, target, name, env: flags.env, secret: flags.secret, dryRun: flags.dryRun, value, ask })
			if (plan.result.changed && !flags.dryRun) {
				await saveConfig(source, plan.source, validateSet({ project, target, name, env: flags.env }))
			}
			print(plan.result, renderSet(plan.result))
			return 0
		}

		throw new DotgenError(`Unknown command "${command}".`, "usage")
	} catch (error) {
		if (!(error instanceof DotgenError)) {
			if (!flags.json) throw error
			out(JSON.stringify({ error: { code: "internal", message: "Unexpected error." } }, null, 2))
			return 1
		}
		if (flags.json) out(JSON.stringify({ error: { code: error.code, message: error.message } }, null, 2))
		else err(`✗ ${error.message}`)
		return 1
	}
}
