import { defineConfig } from "vitest/config";

// Unit-Tests der reinen Logik in Node (Web Crypto ist dort vorhanden). Die API testet
// test/api.integration.mjs gegen wrangler dev (npm run test:api).
export default defineConfig({
  test: { include: ["test/**/*.test.ts"] },
});
