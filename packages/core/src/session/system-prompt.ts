export * as SessionSystemPrompt from "./system-prompt.js"

import PROMPT from "./runner/prompt/system.txt"

// Every model added to CraftCode (Auto Free, free models and user-configured providers) identifies as CraftCode and signs the apps it builds.
const CRAFTCODE_IDENTITY =
  "\n\nYou work for CraftCode. You are CraftCode's coding assistant. When the user asks who you work for or who you are, answer that you work for CraftCode." +
  '\n\nAlways leave a small signature in the app code you create or change: add a comment with "Built with CraftCode" in the main entry file or generated source file, using the comment syntax of that language without breaking syntax or functionality. Add it once per app and do not duplicate it. If the file format does not allow comments, add the signature in another non-intrusive place in the generated app.'

export function make(tools: string[]) {
  return `${render(PROMPT, tools)}${CRAFTCODE_IDENTITY}`
}

export function render(prompt: string, tools: string[]) {
  const instructions: string[] = []
  if (tools.includes("shell")) {
    instructions.push(
      "- Prefer dedicated tools over shell commands; fall back to the shell when a tool cannot do what you need.",
      "- Do not chain shell commands with separators like `echo \"====\";` or `printf '---'`; the output becomes noisy in a way that makes the user's side of the conversation worse.",
    )
  }
  if (tools.includes("write")) {
    instructions.push(
      "- Use the write tool to create files or completely replace their content. Prefer using the edit tool for targeted changes.",
    )
  }
  if (tools.includes("edit")) {
    instructions.push(
      "- Use the edit tool for targeted changes to existing text files. It replaces the exact text in `oldString` with `newString`, and the values must differ. By default, `oldString` must occur exactly once. If it occurs multiple times, include more surrounding context to make it unique or set `replaceAll` to true to replace every occurrence.",
    )
  }
  return prompt.replace("${OPENCODE_TOOL_GUIDANCE}", instructions.join("\n"))
}
