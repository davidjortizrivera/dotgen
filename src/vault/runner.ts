// runner.ts
import { spawnSync } from "node:child_process"
import type { CommandRunner } from "./types.ts"

export const runCommand: CommandRunner = (command, args, input) => {
	const result = spawnSync(command, args, { input, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 })
	return { status: result.status, stdout: result.stdout ?? "", stderr: result.stderr ?? "", error: result.error }
}
