// memoryStore.ts
import type { CommandResult, CommandRunner, SecretStore } from "../../src/vault/types.ts"

export class MemoryStore implements SecretStore {
	readonly backend = "keychain"
	readonly data = new Map<string, string>()
	reads: string[] = []

	get(key: string) {
		this.reads.push(key)
		return this.data.get(key)
	}

	set(key: string, value: string) {
		this.data.set(key, value)
	}

	delete(key: string) {
		this.data.delete(key)
	}

	has(key: string) {
		return this.data.has(key)
	}

	list() {
		return [...this.data.keys()].sort()
	}
}

export interface RunnerCall {
	command: string
	args: string[]
	input?: string
}

// Records every call; `reply` decides the result.
export function fakeRunner(reply: (call: RunnerCall) => Partial<CommandResult> = () => ({})): { runner: CommandRunner; calls: RunnerCall[] } {
	const calls: RunnerCall[] = []
	const runner: CommandRunner = (command, args, input) => {
		const call = { command, args, input }
		calls.push(call)
		return { status: 0, stdout: "", stderr: "", ...reply(call) }
	}
	return { runner, calls }
}
