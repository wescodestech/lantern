import { defineConfig, devices } from "@playwright/test";

// Runs against an already started Compose stack with a fresh database volume.
export default defineConfig({
  testDir: "./tests",
  workers: 1,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    headless: true,
    baseURL: "http://localhost:3000",
    trace: "retain-on-failure",
  },
});
