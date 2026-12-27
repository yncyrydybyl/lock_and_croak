import { defineConfig } from "vitest/config";

// e2e/ is a standalone Playwright project and is never collected here.
export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/widget/test/**/*.test.ts", "apps/widget/src/**/*.test.ts"],
    testTimeout: 30_000,
  },
});
