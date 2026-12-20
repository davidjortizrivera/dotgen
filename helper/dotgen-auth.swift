// dotgen-auth.swift
import Foundation
import LocalAuthentication

enum Exit {
	static let authenticated: Int32 = 0
	static let refused: Int32       = 1
	static let unavailable: Int32   = 2
}

func value(after flag: String) -> String? {
	let arguments = CommandLine.arguments
	guard let index = arguments.firstIndex(of: flag), index + 1 < arguments.count else {
		return nil
	}
	return arguments[index + 1]
}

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

let reason = value(after: "--reason") ?? "dotgen wants to read a secret"
let biometrics = LAPolicy.deviceOwnerAuthenticationWithBiometrics
let password = LAPolicy.deviceOwnerAuthentication

guard canAsk(password) else {
	FileHandle.standardError.write(Data("This Mac can't ask for Touch ID or a password.\n".utf8))
	exit(Exit.unavailable)
}

if CommandLine.arguments.contains("--check") {
	exit(Exit.authenticated)
}

if canAsk(biometrics) {
	let first = ask(biometrics, reason: reason)
	if first.granted {
		exit(Exit.authenticated)
	}
	if !first.fallback {
		exit(Exit.refused)
	}
}

exit(ask(password, reason: reason).granted ? Exit.authenticated : Exit.refused)
