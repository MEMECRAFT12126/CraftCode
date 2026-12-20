import { cp, mkdir } from "node:fs/promises"
import { dirname, resolve } from "node:path"

const root = resolve(import.meta.dirname, "..")
const dist = resolve(root, "dist")
const functions = resolve(root, "functions")

await mkdir(dist, { recursive: true })
await cp(functions, resolve(dist, "functions"), { recursive: true })
console.log("Functions copied to dist/functions")