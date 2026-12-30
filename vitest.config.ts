import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    // Some tests grow hundreds of trees; under coverage on a busy machine that takes a while.
    testTimeout: 30000,
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov"],
      include: [
        "src/data/**/*.ts",
        "src/types.ts",
        "src/lib/ascii/**/*.ts",
        "src/lib/highlight.ts",
        "src/lib/markdown.ts",
      ],
      thresholds: {
        lines: 80,
        statements: 80,
        functions: 80,
        branches: 80,
      },
    },
  },
});
