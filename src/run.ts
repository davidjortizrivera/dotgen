// run.ts
import { spawn } from "node:child_process"
import { constants } from "node:os"
import { resolve, sep } from "node:path"
import { detectProject, expandHome, getProject, realPath } from "./config.ts"
import { DotgenError } from "./errors.ts"
import { assertTarget } from "./inspect.ts"
import { flatten } from "./names.ts"
import { resolveProject } from "./resolve.ts"
import type { Config, Project } from "./schema.ts"
import type { RunOptions } from "./types.ts"
import { resolveEntries } from "./vault/vault.ts"

const forwarded = ["SIGINT", "SIGTERM", "SIGHUP"] as const

// The target to run for: the one asked for, the only one, or the one whose folder holds `cwd`.
function pickTarget(name: string, project: Project, requested: string | undefined, cwd: string): string {
	if (requested) {
		assertTarget(name, project, requested)
		return requested
	}
	const names = Object.keys(project.targets)
	if (names.length === 1) return names[0]!
	const here = realPath(cwd)
	const root = resolve(expandHome(project.path))
	const inside = names
		.map((target) => ({ target, dir: realPath(resolve(root, project.targets[target]!.dir)) }))
		.filter((item) => here === item.dir || here.startsWith(item.dir + sep))
		.sort((a, b) => b.dir.length - a.dir.length)
	if (inside[0]) return inside[0].target
	throw new DotgenError(`${name} has several targets (${names.join(", ")}) and the current folder isn't inside one: choose with --target.`, "usage")
}

// A command that can't start follows the shell's convention: 127 not found, 126 not executable.
function startFailure(program: string, error: NodeJS.ErrnoException): DotgenError {
	if (error.code === "ENOENT") return new DotgenError(`Couldn't run ${program}: command not found. Is it installed and on your PATH?`, "command_failed", 127)
	if (error.code === "EACCES") return new DotgenError(`Couldn't run ${program}: permission denied. Is it executable?`, "command_failed", 126)
	return new DotgenError(`Couldn't run ${program}: ${error.message}`, "command_failed")
}

function wait(command: string[], variables: Record<string, string>, interactive: boolean): Promise<number> {
	const [program, ...args] = command
	return new Promise((done, fail) => {
		const child = spawn(program!, args, { stdio: "inherit", env: { ...process.env, ...variables } })
		// At a terminal, Ctrl-C already reaches the child (same foreground process group): forwarding it
		// too would interrupt it twice, and many dev servers treat the second one as "kill now".
		const handlers = forwarded.map((signal) => {
			const handler = signal === "SIGINT" && interactive ? () => undefined : () => void child.kill(signal)
			process.on(signal, handler)
			return { signal, handler }
		})
		const release = () => {
			for (const item of handlers) process.off(item.signal, item.handler)
		}
		child.on("error", (error) => {
			release()
			fail(startFailure(program!, error))
		})
		child.on("exit", (code, signal) => {
			release()
			done(code ?? 128 + (signal ? (constants.signals[signal] ?? 0) : 0))
		})
	})
}

// Runs a command with the target's variables (secrets from the vault included) in its environment,
// without writing any file. dotgen itself prints nothing.
export async function runWithSecrets(config: Config, options: RunOptions): Promise<number> {
	const { env, command, cwd, vault } = options
	if (command.length === 0) throw new DotgenError("Usage: dotgen run [--env <env>] [--project <name>] [--target <name>] -- <command> [args…]", "usage")
	const name = options.project ?? detectProject(config, cwd)
	const project = getProject(config, name)
	const target = pickTarget(name, project, options.target, cwd)
	const values = resolveProject(config, name, env)
	const entries = resolveEntries(flatten(values[target] ?? {}, [target]), vault)
	const variables: Record<string, string> = {}
	for (const entry of entries) variables[entry.name] = String(entry.value)
	return wait(command, variables, options.interactive ?? process.stdin.isTTY === true)
}
