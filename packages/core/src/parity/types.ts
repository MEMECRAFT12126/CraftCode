export type PermissionMode = "default" | "acceptEdits" | "plan" | "bypass"

export type PermissionAction = "allow" | "ask" | "deny"

export interface PermissionRule {
  readonly tools?: readonly string[]
  readonly paths?: readonly string[]
  readonly action: PermissionAction
  readonly reason?: string
}

export interface PermissionDecision {
  readonly action: PermissionAction
  readonly reason: string
  readonly matched?: string
}

export interface ToolCall {
  readonly tool: string
  readonly input: Record<string, unknown>
  readonly path?: string
}

export interface McpServerConfig {
  readonly command: string
  readonly args?: readonly string[]
  readonly env?: Record<string, string>
  readonly cwd?: string
  readonly timeoutMs?: number
}

export interface McpHttpConfig {
  readonly url: string
  readonly headers?: Record<string, string>
  readonly timeoutMs?: number
}

export type McpServerSpec = McpServerConfig | McpHttpConfig

export interface McpToolApproval {
  readonly action?: PermissionAction
  readonly reason?: string
}

export interface ParityMcpConfig {
  readonly servers?: Record<string, McpServerSpec>
  readonly tools?: Record<string, McpToolApproval>
  readonly startupTimeoutMs?: number
}

export interface ParityHooksConfig {
  readonly [event: string]: readonly ParityHook[]
}

export interface ParityHook {
  readonly command: string
  readonly matcher?: string
  readonly timeoutMs?: number
  readonly failOnError?: boolean
}

export interface ParityAgentConfig {
  readonly name: string
  readonly description?: string
  readonly mode?: string
  readonly model?: string
  readonly tools?: readonly string[]
  readonly permissions?: readonly PermissionRule[]
  readonly prompt: string
}

export interface ParityModeConfig {
  readonly name: string
  readonly description?: string
  readonly prompt?: string
  readonly tools?: readonly string[]
  readonly denyTools?: readonly string[]
  readonly permissions?: readonly PermissionRule[]
}

export interface ParityConfig {
  readonly mcp?: ParityMcpConfig
  readonly hooks?: ParityHooksConfig
  readonly agents?: readonly ParityAgentConfig[]
  readonly modes?: readonly ParityModeConfig[]
  readonly permissions?: readonly PermissionRule[]
  readonly compaction?: {
    readonly thresholdTokens?: number
    readonly reserveTokens?: number
    readonly keepMessages?: number
  }
  readonly tasks?: {
    readonly maxConcurrent?: number
    readonly retentionDays?: number
  }
  readonly telemetry?: {
    readonly enabled?: boolean
    readonly endpoint?: string
  }
  readonly router?: {
    readonly default?: string
    readonly fallbacks?: readonly string[]
    readonly timeoutMs?: number
  }
  readonly freeBuffer?: {
    readonly enabled?: boolean
    readonly reservedTokens?: number
    readonly rotationMinutes?: number
  }
  readonly ollama?: {
    readonly baseURL?: string
    readonly model?: string
    readonly host?: string
  }
}

export interface SessionRecord {
  readonly id: string
  readonly title: string
  readonly directory: string
  readonly model: string
  readonly mode: string
  readonly parentID?: string
  readonly createdAt: number
  readonly updatedAt: number
  readonly messageCount: number
  readonly summary?: string
  readonly transcriptPath?: string
  readonly metadata?: Record<string, unknown>
}

export interface TaskRecord {
  readonly id: string
  readonly prompt: string
  readonly status: "queued" | "running" | "succeeded" | "failed" | "cancelled"
  readonly progress: number
  readonly result?: string
  readonly error?: string
  readonly createdAt: number
  readonly startedAt?: number
  readonly finishedAt?: number
  readonly parentID?: string
  readonly metadata?: Record<string, unknown>
}

export interface CheckpointRecord {
  readonly id: string
  readonly label: string
  readonly createdAt: number
  readonly files: readonly string[]
  readonly root: string
  readonly directory: string
  readonly full?: boolean
}

export interface ShareRecord {
  readonly id: string
  readonly sessionID: string
  readonly title: string
  readonly createdAt: number
  readonly tokenHash: string
  readonly url: string
  readonly expiresAt?: number
  readonly transcript: unknown
}