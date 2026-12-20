// encoding.ts
const prefix = "dotgen-b64:"
const plain = /^[\x20-\x7e]*$/

// Values a keychain tool might mangle (newlines, non-ASCII) are stored as base64.
export function encodeValue(value: string): string {
	return plain.test(value) && !value.startsWith(prefix) ? value : `${prefix}${Buffer.from(value, "utf8").toString("base64")}`
}

export function decodeValue(stored: string): string {
	return stored.startsWith(prefix) ? Buffer.from(stored.slice(prefix.length), "base64").toString("utf8") : stored
}
