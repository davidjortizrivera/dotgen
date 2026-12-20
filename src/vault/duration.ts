// duration.ts
import { DotgenError } from "../errors.ts"

const units: Record<string, number> = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }

export const durationPattern = /^\d+[smhd]$/

export function parseDuration(text: string): number {
	if (!durationPattern.test(text)) throw new DotgenError(`"${text}" isn't a duration: use a number and s, m, h or d (e.g. 10m).`, "usage")
	return Number(text.slice(0, -1)) * units[text.slice(-1)]!
}
