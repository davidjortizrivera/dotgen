// select.ts
import { DotgenError } from "../errors.ts"
import { KeychainStore } from "./keychain.ts"
import { LibsecretStore } from "./libsecret.ts"
import type { CommandRunner, VaultSelection } from "./types.ts"

// `DOTGEN_VAULT` (file, keychain, libsecret) overrides the platform's choice.
// Windows has no backend: there is no way to hand Credential Manager a secret without putting it in argv.
export function selectVault(runner: CommandRunner, platform: string, requested: string | undefined): VaultSelection {
	const forced = requested === "" ? undefined : requested
	if (forced !== undefined && !["file", "keychain", "libsecret"].includes(forced)) {
		throw new DotgenError(`DOTGEN_VAULT="${forced}" isn't a vault: use file, keychain or libsecret (or unset it).`, "usage")
	}
	if (forced === "file") return { backend: "file" }
	if ((forced === undefined || forced === "keychain") && platform === "darwin") return { backend: "keychain", store: new KeychainStore(runner) }
	if ((forced === undefined || forced === "libsecret") && platform === "linux") {
		const probe = runner("secret-tool", ["--help"])
		if (!probe.error) return { backend: "libsecret", store: new LibsecretStore(runner) }
	}
	return { backend: "file" }
}
