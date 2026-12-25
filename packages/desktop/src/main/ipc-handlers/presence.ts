import { Effect, Match } from "effect"
import { PresenceRpcs } from "../../shared/ipc-rpc"
import type { PresenceState } from "../../shared/ipc-contract"
import { configure, getConfig, getStatus, pushRecentFile, setProject, setSession, setState } from "../service/discord-presence"

export const presenceHandlers = PresenceRpcs.toLayer(
  Effect.gen(function* () {
    return PresenceRpcs.of({
      PresenceSetSession: ({ name }) => Effect.sync(() => setSession(name)),
      PresenceSetState: ({ type, file }) =>
        Effect.sync(() => {
          // SAFETY: the IPC type is one of the known presence states; unknown values fall through to editing.
          const state: PresenceState = Match.value(type as PresenceState["type"]).pipe(
          Match.when("idle", () => ({ type: "idle" } satisfies PresenceState)),
          Match.when("dictating", () => ({ type: "dictating" } satisfies PresenceState)),
          Match.when("transcribing", () => ({ type: "transcribing" } satisfies PresenceState)),
          Match.orElse(() => ({ type: "editing", file: file ?? "" } satisfies PresenceState)),
        )

          setState(state)
        }),
      PresencePushRecentFile: ({ path }) => Effect.sync(() => pushRecentFile(path)),

      PresenceSetProject: ({ root }) => Effect.sync(() => setProject(root)),
      PresenceGetStatus: () => Effect.sync(getStatus),
      PresenceGetConfig: () => Effect.sync(getConfig),
      PresenceConfigure: ({ enabled, clientId, buttonUrl }) =>
        Effect.promise(() => configure({ enabled, clientId, buttonUrl })),
    })
  }),
)
