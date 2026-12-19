// skill.ts
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { DotgenError } from "./errors.ts"
import { packageRoot } from "./init.ts"

export function skillSource(): string {
	const file = join(packageRoot, "skills", "dotgen", "SKILL.md")
	if (!existsSync(file)) throw new DotgenError(`The skill file is missing from the package (${file}).`, "skill_missing")
	return file
}

export function skillText(): string {
	return readFileSync(skillSource(), "utf8")
}

export function defaultSkillDir(): string {
	return join(homedir(), ".claude", "skills", "dotgen")
}

// Copies the skill; running it again changes nothing unless the packaged skill changed.
export function installSkill(dir: string): { file: string; status: "created" | "updated" | "unchanged" } {
	const text = skillText()
	const file = join(dir, "SKILL.md")
	const status = !existsSync(file) ? "created" : readFileSync(file, "utf8") === text ? "unchanged" : "updated"
	if (status !== "unchanged") {
		mkdirSync(dir, { recursive: true })
		writeFileSync(file, text)
	}
	return { file, status }
}
