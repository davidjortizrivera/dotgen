// vitest.config.ts
import { defineConfig } from "vitest/config"

export default defineConfig({
	test: {
		env: { DOTGEN_VAULT: "file" }
	}
})
