// An expected dotgen error: the CLI prints the message without a stack and exits with a non-zero code.
// `code` is the stable identifier that `--json` output exposes.
export class DotgenError extends Error {
	override name = "DotgenError"

	constructor(
		message: string,
		readonly code: string = "error",
		// The process exit code the CLI uses for this error.
		readonly exitCode: number = 1
	) {
		super(message)
	}
}
