import { defineConfig } from "vite"

const accountApiUrl = process.env.CRAFTCODE_ACCOUNT_API_URL || "https://craftcode-account-api-production.bddjf00.workers.dev"

export default defineConfig({
  define: {
    __CRAFTCODE_DOWNLOAD_URL__: JSON.stringify(process.env.CRAFTCODE_DOWNLOAD_URL || "/downloads/CraftCode-win-x64.exe"),
    __CRAFTCODE_PORTABLE_URL__: JSON.stringify(process.env.CRAFTCODE_PORTABLE_URL || "/downloads/CraftCode-win-x64-portable.zip"),
    __ACCOUNT_API_URL__: JSON.stringify(accountApiUrl),
  },
  build: {
    sourcemap: false,
    target: "es2022",
    rollupOptions: {
      input: {
        main: "index.html",
        dashboard: "dashboard.html",
      },
    },
  },
})
