import { defineConfig } from "vite"
import { readdirSync } from "node:fs"
import { resolve } from "node:path"

const accountApiUrl = process.env.CRAFTCODE_ACCOUNT_API_URL || "https://craftcode-account-api-production.bddjf00.workers.dev"
const craftauthApiUrl =
  process.env.CRAFTCODE_CRAFTAUTH_API_URL || "https://craftauth-api-production.bddjf00.workers.dev"
const craftcodeAppOrigins = process.env.CRAFTCODE_APP_ORIGINS || ""

// Every page in the site root is its own entry: one HTML file and one module
// under src/pages.
const pages = Object.fromEntries(
  readdirSync(import.meta.dirname)
    .filter((name) => name.endsWith(".html"))
    .map((name) => [name.replace(/\.html$/, ""), resolve(import.meta.dirname, name)]),
)

// Cloudflare Pages serves /caracteristicas for caracteristicas.html. Mirror that
// in dev and preview so the links work the same locally.
function cleanUrls() {
  const middleware = (req, _res, next) => {
    const [pathname, query] = req.url.split("?")
    const name = pathname.slice(1)
    if (pathname !== "/" && !pathname.includes(".") && pages[name]) req.url = `/${name}.html${query ? `?${query}` : ""}`
    next()
  }
  return {
    name: "clean-urls",
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}

export default defineConfig({
  plugins: [cleanUrls()],
  define: {
    __CRAFTCODE_DOWNLOAD_URL__: JSON.stringify(process.env.CRAFTCODE_DOWNLOAD_URL || "/downloads/CraftCode-win-x64.exe"),
    __CRAFTCODE_PORTABLE_URL__: JSON.stringify(
      process.env.CRAFTCODE_PORTABLE_URL || "/downloads/CraftCode-win-x64-portable.zip",
    ),
    __ACCOUNT_API_URL__: JSON.stringify(accountApiUrl),
    __CRAFTAUTH_API_URL__: JSON.stringify(craftauthApiUrl),
    __CRAFTCODE_APP_ORIGINS__: JSON.stringify(craftcodeAppOrigins),
  },
  build: {
    sourcemap: false,
    target: "es2022",
    rollupOptions: {
      input: pages,
    },
  },
})
