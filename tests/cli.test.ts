// cli.test.ts
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { paint, useColor } from "../src/color.ts"
import { main } from "../src/commands.ts"
import { commands, completionScript, helpFor, overview } from "../src/help.ts"
import { packageVersion } from "../src/init.ts"

let output: string[]

beforeEach(() => {
	output = []
	vi.spyOn(console, "log").mockImplementation((line: string) => void output.push(line))
	vi.spyOn(process.stdout, "write").mockImplementation((text: string | Uint8Array) => {
		output.push(String(text))
		return true
	})
})

afterEach(() => {
	vi.restoreAllMocks()
})

describe("help", () => {
	it("every command has usage, options where relevant and examples", () => {
		for (const command of commands) {
			const text = helpFor(command.name)!
			expect(text).toContain("Usage:")
			expect(text).toContain("Examples:")
			expect(command.examples.length).toBeGreaterThan(0)
			expect(command.usage.every((line) => line.startsWith("dotgen"))).toBe(true)
		}
	})

	it("is reachable as `dotgen <command> --help` and `dotgen help <command>`", async () => {
		expect(await main(["vault", "--help"])).toBe(0)
		expect(output.join("\n")).toContain("dotgen vault access helper|security")
		output.length = 0
		expect(await main(["help", "run"])).toBe(0)
		expect(output.join("\n")).toContain("dotgen run [--env")
		output.length = 0
		expect(await main(["--help"])).toBe(0)
		expect(output[0]).toBe(overview())
		expect(overview()).toContain("--version")
		expect(await main(["help", "nope"]).catch((error: Error) => error.message)).toMatch(/dotgen --help/)
	})
})

describe("version", () => {
	it("prints the package version for --version and -V", async () => {
		expect(await main(["--version"])).toBe(0)
		expect(await main(["-V"])).toBe(0)
		expect(output).toEqual([packageVersion(), packageVersion()])
		expect(packageVersion()).toMatch(/^\d+\.\d+\.\d+/)
	})
})

describe("completion", () => {
	it("prints a script for zsh, bash and fish, and rejects anything else", async () => {
		for (const shell of ["zsh", "bash", "fish"]) {
			output.length = 0
			expect(await main(["completion", shell])).toBe(0)
			expect(output.join("")).toContain("dotgen")
			expect(output.join("")).toContain("vault")
		}
		expect(completionScript("zsh")).toContain("#compdef dotgen")
		expect(completionScript("bash")).toContain("complete -F _dotgen dotgen")
		expect(completionScript("fish")).toContain("complete -c dotgen")
		await expect(main(["completion", "powershell"])).rejects.toThrow(/Usage: dotgen completion/)
	})
})

describe("colors", () => {
	it("are off without a terminal, with NO_COLOR, or on a dumb terminal", () => {
		expect(useColor({ isTTY: true }, {})).toBe(true)
		expect(useColor({ isTTY: false }, {})).toBe(false)
		expect(useColor({ isTTY: true }, { NO_COLOR: "1" })).toBe(false)
		expect(useColor({ isTTY: true }, { TERM: "dumb" })).toBe(false)
		expect(useColor({ isTTY: false }, { FORCE_COLOR: "1" })).toBe(true)
		expect(useColor({ isTTY: true }, { FORCE_COLOR: "1", NO_COLOR: "1" })).toBe(false)
		expect(paint(31, "x", false)).toBe("x")
		expect(paint(31, "x", true)).toContain("\u001b[31m")
	})
})
