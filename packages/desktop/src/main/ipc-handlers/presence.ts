import { Effect } from "effect"
import { PresenceRpcs } from "../../shared/ipc-rpc"
import type { PresenceState } from "../../shared/ipc-contract"
import { getStatus, pushRecentFile, setSession, setState } from "../service/discord-presence"

export const presenceHandlers = PresenceRpcs.toLayer(
  Effect.gen(function* () {
    return PresenceRpcs.of({
      PresenceSetSession: ({ name }) => Effect.sync(() => setSession(name)),
      PresenceSetState: ({ type, file }) =>
        Effect.sync(() => {
          const state: PresenceState =
            type === "idle"
              ? { type: "idle" }
              : type === "dictating"
                ? { type: "dictating" }
                : type === "transcribing"
                  ? { type: "transcribing" }
                  : { type: "editing", file: file ?? "" }
          setState(state)
        }),
      PresencePushRecentFile: ({ path }) => Effect.sync(() => pushRecentFile(path)),
      PresenceGetStatus: () => Effect.sync(getStatus),
    })
  }),
)