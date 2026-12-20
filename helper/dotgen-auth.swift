// dotgen-auth.swift
//
// Two jobs, one signed binary:
//
//   dotgen-auth [--reason TEXT] [--check]
//       Touch ID (or the Mac password) through LocalAuthentication.
//       Exit 0 authenticated, 1 refused, 2 this Mac can't ask.
//
//   dotgen-auth keychain <store|read|has|delete|list> …
//       dotgen's secrets in the login keychain, where this binary is the only application the
//       item's access list trusts: `security find-generic-password -w` and every other app get
//       a macOS authorization prompt instead of the value.
//
// Keychain exit codes: 0 ok, 1 Touch ID refused, 2 Touch ID unavailable, 3 not found,
// 4 keychain error, 5 access refused (the person said no to the macOS prompt, or none can be shown).
import Foundation
import LocalAuthentication
import Security

enum Exit {
	static let ok: Int32 = 0
	static let refused: Int32 = 1
	static let unavailable: Int32 = 2
	static let notFound: Int32 = 3
	static let failure: Int32 = 4
	static let denied: Int32 = 5
}

let service = "dotgen"
// Items stored with Touch ID on carry this marker in their comment: the helper then asks for Touch ID on
// every read, change and delete of them, whatever flags the caller passes.
let marker = "dotgen:touch-id"

let arguments = Array(CommandLine.arguments.dropFirst())

func value(after flag: String) -> String? {
	guard let index = arguments.firstIndex(of: flag), index + 1 < arguments.count else {
		return nil
	}
	return arguments[index + 1]
}

func values(after flag: String) -> [String] {
	var found: [String] = []
	for (index, argument) in arguments.enumerated() where argument == flag && index + 1 < arguments.count {
		found.append(arguments[index + 1])
	}
	return found
}

func complain(_ text: String) {
	FileHandle.standardError.write(Data((text + "\n").utf8))
}

// MARK: Touch ID

func canAsk(_ policy: LAPolicy) -> Bool {
	var error: NSError?
	return LAContext().canEvaluatePolicy(policy, error: &error)
}

func ask(_ policy: LAPolicy, reason: String) -> (granted: Bool, fallback: Bool) {
	let context = LAContext()
	let done = DispatchSemaphore(value: 0)
	var granted = false
	var fallback = false
	context.evaluatePolicy(policy, localizedReason: reason) { success, error in
		granted = success
		fallback = (error as? LAError)?.code == .userFallback
		done.signal()
	}
	done.wait()
	return (granted, fallback)
}

// 0 authenticated, 1 refused, 2 unavailable.
func authenticate(reason: String) -> Int32 {
	let biometrics = LAPolicy.deviceOwnerAuthenticationWithBiometrics
	let password = LAPolicy.deviceOwnerAuthentication
	guard canAsk(password) else {
		complain("This Mac can't ask for Touch ID or a password.")
		return Exit.unavailable
	}
	if canAsk(biometrics) {
		let first = ask(biometrics, reason: reason)
		if first.granted {
			return Exit.ok
		}
		if !first.fallback {
			return Exit.refused
		}
	}
	return ask(password, reason: reason).granted ? Exit.ok : Exit.refused
}

// MARK: Keychain

let noPrompt = arguments.contains("--no-prompt")

func describe(_ status: OSStatus) -> String {
	(SecCopyErrorMessageString(status, nil) as String?) ?? "error \(status)"
}

func codeFor(_ status: OSStatus) -> Int32 {
	switch status {
	case errSecItemNotFound:
		return Exit.notFound
	case errSecAuthFailed, errSecUserCanceled, errSecInteractionNotAllowed:
		return Exit.denied
	default:
		return Exit.failure
	}
}

func keychainFailure(_ action: String, _ status: OSStatus) -> Never {
	complain("The keychain couldn't \(action): \(describe(status))")
	exit(codeFor(status))
}

// `--keychain PATH` (tests use a throwaway one); without it, the user's default keychain.
func openKeychain() -> SecKeychain? {
	guard let path = value(after: "--keychain") else {
		return nil
	}
	var keychain: SecKeychain?
	let status = SecKeychainOpen(path, &keychain)
	guard status == errSecSuccess, let opened = keychain else {
		keychainFailure("open \(path)", status)
	}
	return opened
}

func query(account: String?, keychain: SecKeychain?) -> [String: Any] {
	var base: [String: Any] = [
		kSecClass as String: kSecClassGenericPassword,
		kSecAttrService as String: service
	]
	if let account = account {
		base[kSecAttrAccount as String] = account
	}
	if let keychain = keychain {
		base[kSecMatchSearchList as String] = [keychain]
	}
	if noPrompt {
		base[kSecUseAuthenticationUI as String] = kSecUseAuthenticationUIFail
	}
	return base
}

func attributes(of account: String, keychain: SecKeychain?) -> (status: OSStatus, comment: String?) {
	var search = query(account: account, keychain: keychain)
	search[kSecReturnAttributes as String] = true
	search[kSecMatchLimit as String] = kSecMatchLimitOne
	var result: CFTypeRef?
	let status = SecItemCopyMatching(search as CFDictionary, &result)
	guard status == errSecSuccess, let found = result as? [String: Any] else {
		return (status, nil)
	}
	return (status, found[kSecAttrComment as String] as? String)
}

func readData(of account: String, keychain: SecKeychain?) -> (status: OSStatus, data: Data?) {
	var search = query(account: account, keychain: keychain)
	search[kSecReturnData as String] = true
	search[kSecMatchLimit as String] = kSecMatchLimitOne
	var result: CFTypeRef?
	let status = SecItemCopyMatching(search as CFDictionary, &result)
	return (status, result as? Data)
}

// An access list that trusts this binary and nothing else.
func ownAccess(label: String) -> SecAccess {
	var me: SecTrustedApplication?
	var status = SecTrustedApplicationCreateFromPath(nil, &me)
	guard status == errSecSuccess, let trusted = me else {
		keychainFailure("identify the helper", status)
	}
	var access: SecAccess?
	status = SecAccessCreate(label as CFString, [trusted] as CFArray, &access)
	guard status == errSecSuccess, let created = access else {
		keychainFailure("create the access list", status)
	}
	return created
}

func requireTouchID(reason: String) {
	switch authenticate(reason: reason) {
	case Exit.ok:
		return
	case Exit.refused:
		complain("Touch ID was refused or cancelled.")
		exit(Exit.refused)
	default:
		exit(Exit.unavailable)
	}
}

// Asks for Touch ID when the caller wants it or the item was stored with it.
func gate(marked: Bool, reason: String) {
	if marked || arguments.contains("--touch-id") {
		requireTouchID(reason: reason)
	}
}

func readSecretFromStdin() -> String {
	let data = FileHandle.standardInput.readDataToEndOfFile()
	return String(data: data, encoding: .utf8) ?? ""
}

func storeItem(account: String) {
	let keychain = openKeychain()
	let secret = Data(readSecretFromStdin().utf8)
	let reason = value(after: "--reason") ?? "dotgen wants to change a secret"
	let touch = arguments.contains("--touch-id")
	let existing = attributes(of: account, keychain: keychain)
	if existing.status == errSecSuccess {
		gate(marked: existing.comment == marker, reason: reason)
		if arguments.contains("--replace") {
			// A new access list (the item was stored by something else): delete and add again.
			let removed = SecItemDelete(query(account: account, keychain: keychain) as CFDictionary)
			if removed != errSecSuccess && removed != errSecItemNotFound {
				keychainFailure("replace the secret", removed)
			}
		} else {
			// Keeps the item's access list; only the value (and the Touch ID marker) change.
			let update: [String: Any] = [kSecValueData as String: secret, kSecAttrComment as String: touch ? marker : ""]
			let status = SecItemUpdate(query(account: account, keychain: keychain) as CFDictionary, update as CFDictionary)
			guard status == errSecSuccess else {
				keychainFailure("update the secret", status)
			}
			return
		}
	} else if existing.status != errSecItemNotFound {
		keychainFailure("look up the secret", existing.status)
	}
	var item = query(account: account, keychain: nil)
	item[kSecAttrLabel as String] = "dotgen"
	item[kSecAttrAccess as String] = ownAccess(label: "dotgen: \(account)")
	item[kSecValueData as String] = secret
	if touch {
		item[kSecAttrComment as String] = marker
	}
	if let keychain = keychain {
		item[kSecUseKeychain as String] = keychain
	}
	let status = SecItemAdd(item as CFDictionary, nil)
	guard status == errSecSuccess else {
		keychainFailure("store the secret", status)
	}
}

// Prints `{"account": "value"}` for the accounts found; a missing one is just absent.
func readItems(accounts: [String]) {
	let keychain = openKeychain()
	let reason = value(after: "--reason") ?? "dotgen wants to read secrets"
	var marked = false
	for account in accounts {
		let found = attributes(of: account, keychain: keychain)
		if found.status == errSecSuccess && found.comment == marker {
			marked = true
		}
	}
	gate(marked: marked, reason: reason)
	var output: [String: String] = [:]
	for account in accounts {
		let result = readData(of: account, keychain: keychain)
		if result.status == errSecItemNotFound {
			continue
		}
		guard result.status == errSecSuccess, let data = result.data else {
			keychainFailure("read the secret", result.status)
		}
		output[account] = String(data: data, encoding: .utf8) ?? ""
	}
	guard let json = try? JSONSerialization.data(withJSONObject: output, options: [.sortedKeys]) else {
		complain("Couldn't encode the secrets.")
		exit(Exit.failure)
	}
	FileHandle.standardOutput.write(json)
}

func deleteItem(account: String) {
	let keychain = openKeychain()
	let existing = attributes(of: account, keychain: keychain)
	if existing.status == errSecItemNotFound {
		exit(Exit.notFound)
	}
	if existing.status != errSecSuccess {
		keychainFailure("look up the secret", existing.status)
	}
	gate(marked: existing.comment == marker, reason: value(after: "--reason") ?? "dotgen wants to delete a secret")
	let status = SecItemDelete(query(account: account, keychain: keychain) as CFDictionary)
	guard status == errSecSuccess else {
		keychainFailure("delete the secret", status)
	}
}

func hasItem(account: String) {
	let found = attributes(of: account, keychain: openKeychain())
	if found.status == errSecSuccess {
		exit(Exit.ok)
	}
	if found.status == errSecItemNotFound {
		exit(Exit.notFound)
	}
	keychainFailure("look up the secret", found.status)
}

// Account names only: no value is read, so no authorization is asked.
func listItems() {
	var search = query(account: nil, keychain: openKeychain())
	search[kSecReturnAttributes as String] = true
	search[kSecMatchLimit as String] = kSecMatchLimitAll
	var result: CFTypeRef?
	let status = SecItemCopyMatching(search as CFDictionary, &result)
	if status == errSecItemNotFound {
		FileHandle.standardOutput.write(Data("[]".utf8))
		return
	}
	guard status == errSecSuccess, let found = result as? [[String: Any]] else {
		keychainFailure("list the secrets", status)
	}
	let accounts = found.compactMap { $0[kSecAttrAccount as String] as? String }.sorted()
	guard let json = try? JSONSerialization.data(withJSONObject: accounts) else {
		exit(Exit.failure)
	}
	FileHandle.standardOutput.write(json)
}

func keychainMain() -> Never {
	let rest = Array(arguments.dropFirst())
	guard let action = rest.first else {
		complain("Usage: dotgen-auth keychain store|read|has|delete|list …")
		exit(Exit.failure)
	}
	let account = value(after: "--key")
	switch action {
	case "store":
		guard let account = account else { complain("store needs --key"); exit(Exit.failure) }
		storeItem(account: account)
	case "read":
		readItems(accounts: values(after: "--key"))
	case "has":
		guard let account = account else { complain("has needs --key"); exit(Exit.failure) }
		hasItem(account: account)
	case "delete":
		guard let account = account else { complain("delete needs --key"); exit(Exit.failure) }
		deleteItem(account: account)
	case "list":
		listItems()
	default:
		complain("Unknown keychain action \(action).")
		exit(Exit.failure)
	}
	exit(Exit.ok)
}

// MARK: Main

if arguments.first == "keychain" {
	keychainMain()
}

let reason = value(after: "--reason") ?? "dotgen wants to read a secret"

if arguments.contains("--check") {
	exit(canAsk(LAPolicy.deviceOwnerAuthentication) ? Exit.ok : Exit.unavailable)
}

exit(authenticate(reason: reason))
