// redact.ts
const minimumSecretLength = 4

// Error text from a parser can quote the source (`Unexpected identifier 'abc'`); quoted pieces are dropped.
export function redactQuoted(text: string): string {
	const firstLine = text.split("\n")[0] ?? ""
	return firstLine.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "…")
}

// Last line of defence for agent-facing output: any known secret value is masked wherever it appears.
export function redactSecrets(text: string, secrets: string[]): string {
	let result = text
	for (const secret of secrets) {
		if (secret.length >= minimumSecretLength) result = result.replaceAll(secret, "***")
	}
	return result
}
