import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

const PresenceType = Schema.Literals(["idle", "dictating", "transcribing", "editing"])

export const PresenceSetSession = Rpc.make("PresenceSetSession", {
  payload: { name: Schema.String },
})

export const PresenceSetState = Rpc.make("PresenceSetState", {
  payload: { type: PresenceType, file: Schema.optional(Schema.String) },
})

export const PresencePushRecentFile = Rpc.make("PresencePushRecentFile", {
  payload: { path: Schema.String },
})

export const PresenceGetStatus = Rpc.make("PresenceGetStatus", {
  success: Schema.Struct({ enabled: Schema.Boolean, connected: Schema.Boolean }),
})

export const PresenceRpcs = RpcGroup.make(
  PresenceSetSession,
  PresenceSetState,
  PresencePushRecentFile,
  PresenceGetStatus,
)