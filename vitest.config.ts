// vitest.config.ts
import { tmpdir } from "node:os"
import { join } from "node:path"
import { defineConfig } from "vitest/config"

export default defineConfig({
	test: {
		// A test that forgets to point DOTGEN_CONFIG_DIR at its own folder writes here, never to ~/.config/dotgen.
		env: { DOTGEN_VAULT: "file", DOTGEN_CONFIG_DIR: join(tmpdir(), "dotgen-vitest-config") }
	}
})
