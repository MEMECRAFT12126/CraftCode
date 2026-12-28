import { createSignal, onMount } from "solid-js"
import { createSimpleContext } from "@opencode/ui/context"

const VERSION = "1.0.0"

const GITHUB_API = "https://api.github.com/repos/MEMECRAFT12126/CraftCode/releases/latest"

const ACCOUNT_API = "https://craftcode-account-api-production.bddjf00.workers.dev"

const UPDATE_SEEN_KEY = "craftcode_update_seen"

type UpdateStatus = "checking" | "up-to-date" | "update-available" | "error"

type UpdateState = {
  readonly status: UpdateStatus
  readonly currentVersion?: string
  readonly latestVersion?: string
  readonly updateUrl?: string
  readonly error?: string
}

const initialState: UpdateState = {
  status: "checking",
}

type UpdateMachine = {
  readonly state: UpdateState
  readonly checkForUpdate: () => Promise<void>
}

const parseVersion = (v: string): number[] => v.split(".").map((n) => Number.parseInt(n, 10))

// SAFETY: versions are semver strings; malformed input yields NaN and is treated as not-newer.
const isNewer = (a: string, b: string): boolean => {
  const [a1, a2, a3] = parseVersion(a)
  const [b1, b2, b3] = parseVersion(b)

  if (a1 !== b1) return a1 > b1

  if (a2 !== b2) return a2 > b2

  return a3 > b3
}

export const useUpdate = (): UpdateMachine => {
  const [state, setState] = createSignal<UpdateState>(initialState)

  const checkForUpdate = async () => {
    setState({ ...initialState, status: "checking" })

    try {
      // When the owner presses "Actualizar" in the admin panel, every app hides the download notice.
      const status = await fetch(`${ACCOUNT_API}/status`, { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)

      const updateAt = Number(status?.update_at ?? 0)
      const seen = Number(localStorage.getItem(UPDATE_SEEN_KEY) ?? "0")

      if (updateAt > 0 && updateAt > seen) {
        localStorage.setItem(UPDATE_SEEN_KEY, String(updateAt))
        setState({ status: "up-to-date", currentVersion: VERSION })

        return
      }

      const response = await fetch(GITHUB_API, {
        headers: { Accept: "application/vnd.github+json" },
      })

      if (!response.ok) {
        if (response.status === 403 || response.status === 401) {
          setState({ status: "up-to-date", currentVersion: VERSION })

          return
        }

        throw new Error(`GitHub API responded ${response.status}`)
      }

      // SAFETY: the GitHub release API returns a JSON object with optional version fields.
      const json = (await response.json()) as { tag_name?: string; html_url?: string }
      const latest = json.tag_name?.replace(/^v/, "")

      if (!latest || !isNewer(latest, VERSION)) {
        setState({ status: "up-to-date", currentVersion: VERSION })

        return
      }

      setState({
        status: "update-available",
        currentVersion: VERSION,
        latestVersion: latest,
        updateUrl: json.html_url ?? `https://github.com/MEMECRAFT12126/CraftCode/releases/tag/v${latest}`,
      })
    } catch (error) {
      setState({ status: "error", error: String(error) })
    }
  }

  onMount(() => {
    void checkForUpdate()
  })

  return {
    state: state(),
    checkForUpdate,
  }
}

export const { use: useUpdateContext, provider: UpdateProvider } = createSimpleContext({
  name: "Update",
  init: () => {
    return useUpdate()
  },
})
