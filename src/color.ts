// color.ts
// Colors only for a person at a terminal: off when the stream isn't a TTY, when NO_COLOR is set, or for TERM=dumb.
export function useColor(stream: { isTTY?: boolean } = process.stderr, env: NodeJS.ProcessEnv = process.env): boolean {
	if (env.NO_COLOR !== undefined && env.NO_COLOR !== "") return false
	if (env.FORCE_COLOR !== undefined && env.FORCE_COLOR !== "" && env.FORCE_COLOR !== "0") return true
	return stream.isTTY === true && env.TERM !== "dumb"
}

export function paint(code: number, text: string, enabled: boolean = useColor()): string {
	return enabled ? `\u001b[${code}m${text}\u001b[0m` : text
}

export const red = (text: string, enabled?: boolean) => paint(31, text, enabled)
export const yellow = (text: string, enabled?: boolean) => paint(33, text, enabled)
