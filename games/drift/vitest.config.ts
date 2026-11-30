import { defineProject } from "vitest/config";

export default defineProject({
  test: { name: "drift", include: ["src/**/*.test.ts"] },
});
