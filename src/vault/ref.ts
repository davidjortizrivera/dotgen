// ref.ts
import { DotgenError } from "../errors.ts"
import type { Entry } from "../types.ts"

const open = "\u0001dotgen:secret:"
const close = "\u0002"
const pattern = /\u0001dotgen:secret:([^\u0001\u0002]*)\u0002/g
const keyPattern = /^[A-Za-z0-9_./:-]{1,200}$/

export const placeholder = "secret"

export function secretRef(key: string): string {
	if (typeof key !== "string" || !keyPattern.test(key) || key.split("/").some((part) => part === "..")) {
		throw new DotgenError("secret(key): the key can only use letters, digits and _ . / : - (up to 200 characters, no `..` parts).", "invalid_key")
	}
	return `${open}${key}${close}`
}

export function refKeys(value: unknown): string[] {
	if (typeof value !== "string") return []
	return [...value.matchAll(pattern)].map((match) => match[1]!)
}

export function hasRef(value: unknown): boolean {
	return refKeys(value).length > 0
}

export function replaceRefs(text: string, resolve: (key: string) => string): string {
	return text.replace(pattern, (_, key: string) => resolve(key))
}

// For checks that must not read the store: every reference becomes a harmless stand-in.
export function maskRefs(entries: Entry[]): { entries: Entry[]; hadRefs: boolean } {
	let hadRefs = false
	const masked = entries.map((entry) => {
		if (typeof entry.value !== "string" || !hasRef(entry.value)) return entry
		hadRefs = true
		return { ...entry, value: replaceRefs(entry.value, () => placeholder) }
	})
	return { entries: masked, hadRefs }
}
