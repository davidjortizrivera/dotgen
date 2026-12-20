// select.ts
import { DotgenError } from "../errors.ts"
import { KeychainHelperStore } from "./helperStore.ts"
import { KeychainStore } from "./keychain.ts"
import { LibsecretStore } from "./libsecret.ts"
import { helperPath, helperState } from "./touchid.ts"
import type { CommandRunner, KeychainAccess, KeychainStores, VaultSelection } from "./types.ts"

export interface SelectOptions {
	access?: KeychainAccess
	helper?: string
	touchId?: boolean
}

// Both ways into the macOS keychain, with the same items behind them.
export function keychainStores(runner: CommandRunner, helper: string, touchId: boolean): KeychainStores {
	return { security: new KeychainStore(runner), helper: new KeychainHelperStore(runner, helper, { touchId }) }
}

// `DOTGEN_VAULT` (file, keychain, libsecret) overrides the platform's choice.
// Windows has no backend: there is no way to hand Credential Manager a secret without putting it in argv.
export function selectVault(runner: CommandRunner, platform: string, requested: string | undefined, options: SelectOptions = {}): VaultSelection {
	const forced = requested === "" ? undefined : requested
	if (forced !== undefined && !["file", "keychain", "libsecret"].includes(forced)) {
		throw new DotgenError(`DOTGEN_VAULT="${forced}" isn't a vault: use file, keychain or libsecret (or unset it).`, "usage")
	}
	if (forced === "file") return { backend: "file" }
	if ((forced === undefined || forced === "keychain") && platform === "darwin") {
		if (options.access !== "helper") return { backend: "keychain", store: new KeychainStore(runner) }
		// Fails closed: with keychainAccess "helper" there is no quiet fallback to `security`.
		const helper = options.helper ?? helperPath()
		if (helperState(platform, helper) !== "available") {
			throw new DotgenError(`keychainAccess is "helper" but the helper isn't installed (${helper}). Reinstall dotgen, build it with \`bun run build:helper\`, or remove keychainAccess from the config.`, "vault_unavailable")
		}
		return { backend: "keychain", store: new KeychainHelperStore(runner, helper, { touchId: options.touchId ?? false }) }
	}
	if ((forced === undefined || forced === "libsecret") && platform === "linux") {
		const probe = runner("secret-tool", ["--help"])
		if (!probe.error) return { backend: "libsecret", store: new LibsecretStore(runner) }
	}
	return { backend: "file" }
}
