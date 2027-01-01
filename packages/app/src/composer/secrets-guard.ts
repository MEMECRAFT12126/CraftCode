// Detecta tokens y claves escritos en el compositor para bloquear el envío y pedir que se guarden en
// Configuración → Secretos. No devuelve el valor encontrado: solo el tipo.

export type DetectedSecret = { kind: string }

const PATTERNS: ReadonlyArray<{ kind: string; pattern: RegExp }> = [
  { kind: "OpenAI / Anthropic", pattern: /\bsk-(?:ant-|proj-|live-)?[A-Za-z0-9_-]{20,}\b/ },
  { kind: "GitHub", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/ },
  { kind: "AWS", pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { kind: "Google", pattern: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { kind: "Slack", pattern: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { kind: "Stripe", pattern: /\b(?:sk|rk)_live_[0-9A-Za-z]{16,}\b/ },
  { kind: "Discord", pattern: /\b(?:mfa\.[A-Za-z0-9_-]{20,}|[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{25,})\b/ },
  { kind: "JWT", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { kind: "Cloudflare", pattern: /\b(?:cf-|CF)[A-Za-z0-9_-]{0,2}[A-Za-z0-9_-]{37,}\b/ },
  { kind: "GitLab", pattern: /\bglpat-[A-Za-z0-9_-]{20,}\b/ },
  { kind: "npm", pattern: /\bnpm_[A-Za-z0-9]{30,}\b/ },
  { kind: "Telegram", pattern: /\b\d{8,10}:[A-Za-z0-9_-]{35}\b/ },
  { kind: "Hugging Face", pattern: /\bhf_[A-Za-z0-9]{20,}\b/ },
  { kind: "Resend", pattern: /\bre_[A-Za-z0-9_-]{24,}\b/ },
  { kind: "Supabase", pattern: /\bsbp_[A-Za-z0-9]{30,}\b/ },
  {
    kind: "token",
    pattern: /\b(?:api[_-]?key|api[_-]?token|access[_-]?token|auth[_-]?token|secret[_-]?key|client[_-]?secret|github[_-]?token|cloudflare[_-]?(?:api[_-]?)?token)\b\s*[:=]\s*["']?[A-Za-z0-9_./+-]{16,}/i,
  },
  { kind: "token", pattern: /\bBearer\s+[A-Za-z0-9._~+/-]{24,}=*/ },
]

export function detectSecret(text: string): DetectedSecret | null {
  if (!text) return null

  for (const item of PATTERNS) {
    if (item.pattern.test(text)) return { kind: item.kind }
  }

  return null
}
