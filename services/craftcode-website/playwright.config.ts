import { defineConfig, devices } from "@playwright/test"

export default defineConfig({
  testDir: "./test",
  fullyParallel: true,
  reporter: "list",
  use: {
    baseURL: process.env.TEST_URL ?? "http://localhost:4173",
    headless: true,
    launchOptions: {
      args: ["--no-sandbox"],
      channel: process.env.PLAYWRIGHT_CHANNEL ?? undefined,
    },
  },
  projects: [
    {
      name: "chromium",
      use: devices["Desktop Chrome"],
    },
  ],
})
