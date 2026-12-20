// atomic.ts
import { chmodSync, closeSync, existsSync, openSync, realpathSync, renameSync, statSync, unlinkSync, writeSync } from "node:fs"
import { basename, dirname, join } from "node:path"

// Writes `content` next to `file` and renames it into place, so a crash or a full disk never leaves a
// half-written file, and a symlink at `file` is replaced instead of written through. The file is
// private from the first byte: `mode` applies at creation, never after the content is there.
export function writeAtomic(file: string, content: string, mode: number) {
	const temporary = join(dirname(file), `.${basename(file)}.${process.pid}.${Date.now()}.tmp`)
	const descriptor = openSync(temporary, "wx", mode)
	try {
		writeSync(descriptor, content)
	} catch (error) {
		closeSync(descriptor)
		unlinkSync(temporary)
		throw error
	}
	closeSync(descriptor)
	try {
		chmodSync(temporary, mode)
		renameSync(temporary, file)
	} catch (error) {
		unlinkSync(temporary)
		throw error
	}
}

// Like `writeAtomic`, but through a symlink to a real file (a dotfiles repo) so the link stays a link.
export function writeAtomicThrough(file: string, content: string, mode: number) {
	writeAtomic(existsSync(file) ? realpathSync(file) : file, content, mode)
}

// The mode an existing file has, or the fallback.
export function modeOf(file: string, fallback: number): number {
	return existsSync(file) ? statSync(file).mode & 0o777 : fallback
}
