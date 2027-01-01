export * as ComputerTool from "./computer.js"

import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import { ToolFailure } from "@opencode/ai/effect"
import type { Context } from "@opencode/plugin/effect/plugin"
import { Effect, Schema } from "effect"
import { Permission } from "../../permission.js"

export const name = "computer"

const IMAGE_MAX_EDGE = 1600
const SCRIPT_TIMEOUT_MS = 60_000
const MAX_BATCH_STEPS = 40

export const description = `Control this computer's real mouse and keyboard, and view the screen.

Actions:
- batch: run several actions in one call, in order, and take ONE screenshot at the end (or wherever you put a screenshot step). Use this for multi-step work: type a URL, press enter, wait, then screenshot; or click search, type a query, press enter, screenshot. NEVER call the tool once per click, key or scroll: every action of a sequence belongs in one batch (up to 40 steps). One screenshot at the end is enough; each screenshot is sent to the model and is what makes a session slow. A batch stops at the first failing step.
- screenshot: capture the whole screen and return it as an image. Start with this, and take a new screenshot after actions that change what is on screen.
- move: move the mouse pointer to (x, y).
- click: click at (x, y), or where the pointer is when x and y are omitted. Optional button (left, right, middle) and clicks (1 to 5).
- drag: press the button at (x, y), drag to (toX, toY), and release.
- scroll: scroll at (x, y), or where the pointer is when x and y are omitted. amount is in wheel notches: positive scrolls up, negative scrolls down.
- type: write text into the focused window character by character, as a person types. It does not use or change the clipboard, so the user's copied text stays intact.
- key: press a key or key combination, such as "enter", "tab", "esc", "ctrl+c", "ctrl+v", "alt+tab", "ctrl+shift+s" or "f5". Modifiers: ctrl, alt, shift.
- wait: wait ms milliseconds for the screen to update.

Coordinates use the screenshot's pixel grid: (0, 0) is the top-left of the returned screenshot image. The screen is scaled down to at most ${IMAGE_MAX_EDGE} pixels on its longest side; always use the width and height reported by the latest screenshot and measure from that image. The virtual screen includes every monitor.

Keep the number of calls small. For example, to search Gmail, send one batch with key ctrl+l, type the Gmail search URL, key enter, wait 2500, and screenshot. Only add a screenshot step when you need to see the result; extra screenshots slow the session down.

The pointer stays under the user's control. Do not click destructive buttons, confirm payments, send messages, or close unsaved work without asking the user first. If the user already asked you to reply or send something, that request is your permission: do it and verify the result with a screenshot. When the user asks for something in a web app that has no connected integration (for example, check or answer email), use this tool directly instead of asking them to connect it; work autonomously while they are idle.`

const xField = Schema.optionalKey(Schema.Number).annotate({
  description: "Horizontal coordinate in screenshot pixels, from the left edge (0 to screenshot width).",
})
const yField = Schema.optionalKey(Schema.Number).annotate({
  description: "Vertical coordinate in screenshot pixels, from the top edge (0 to screenshot height).",
})
const buttonField = Schema.optionalKey(Schema.Literals(["left", "right", "middle"])).annotate({
  description: "Mouse button for click and drag. Defaults to left.",
})
const amountField = Schema.optionalKey(Schema.Number).annotate({
  description: "Scroll wheel notches for scroll. Positive scrolls up, negative scrolls down.",
})

export const Step = Schema.Struct({
  action: Schema.Literals(["screenshot", "move", "click", "drag", "scroll", "type", "key", "wait"]).annotate({
    description: "The action to perform for this step.",
  }),
  x: xField,
  y: yField,
  toX: Schema.optionalKey(Schema.Number).annotate({ description: "Drag end horizontal coordinate in screenshot pixels." }),
  toY: Schema.optionalKey(Schema.Number).annotate({ description: "Drag end vertical coordinate in screenshot pixels." }),
  button: buttonField,
  clicks: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 }))).annotate({
    description: "How many times to click for click. Defaults to 1.",
  }),
  amount: amountField,
  text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(4000))).annotate({
    description: "Text to type into the focused window for the type action.",
  }),
  keys: Schema.optionalKey(Schema.String).annotate({
    description: "Key or key combination for the key action, such as enter, tab, ctrl+c or alt+tab.",
  }),
  ms: Schema.optionalKey(Schema.Number).annotate({
    description: "Milliseconds to wait for the wait action.",
  }),
})

type StepInput = typeof Step.Type

export const Input = Schema.Struct({
  action: Schema.Literals(["batch", "screenshot", "move", "click", "drag", "scroll", "type", "key", "wait"]).annotate({
    description: "The computer action to perform, or batch to run several steps in one call.",
  }),
  x: xField,
  y: yField,
  toX: Schema.optionalKey(Schema.Number).annotate({ description: "Drag end horizontal coordinate in screenshot pixels." }),
  toY: Schema.optionalKey(Schema.Number).annotate({ description: "Drag end vertical coordinate in screenshot pixels." }),
  button: buttonField,
  clicks: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 }))).annotate({
    description: "How many times to click for click. Defaults to 1.",
  }),
  amount: amountField,
  text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(4000))).annotate({
    description: "Text to type into the focused window for the type action.",
  }),
  keys: Schema.optionalKey(Schema.String).annotate({
    description: "Key or key combination for the key action, such as enter, tab, ctrl+c or alt+tab.",
  }),
  ms: Schema.optionalKey(Schema.Number).annotate({
    description: "Milliseconds to wait for the wait action.",
  }),
  steps: Schema.optionalKey(Schema.Array(Step)).annotate({
    description: "Ordered steps for the batch action. A screenshot step inside the batch returns the screen image.",
  }),
})

const Output = Schema.String

export const powerShellScript = `$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CraftCodeNative {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, int data, UIntPtr extraInfo);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT point);
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBDINPUT { public ushort wVk; public ushort wScan; public uint dwFlags; public uint time; public UIntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public UIntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Explicit)] public struct INPUTUNION { [FieldOffset(0)] public MOUSEINPUT mi; [FieldOffset(0)] public KEYBDINPUT ki; }
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public INPUTUNION u; }
  [DllImport("user32.dll")] public static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
  static void TypeKey(ushort vk, ushort scan, uint flags) {
    INPUT[] inputs = new INPUT[2];
    inputs[0].type = 1; inputs[0].u.ki.wVk = vk; inputs[0].u.ki.wScan = scan; inputs[0].u.ki.dwFlags = flags;
    inputs[1].type = 1; inputs[1].u.ki.wVk = vk; inputs[1].u.ki.wScan = scan; inputs[1].u.ki.dwFlags = flags | 2;
    SendInput(2, inputs, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void TypeText(string text) {
    int count = 0;
    foreach (char ch in text) { if (ch != (char)13) count++; }
    if (count == 0) return;
    INPUT[] inputs = new INPUT[count * 2];
    int n = 0;
    foreach (char ch in text) {
      if (ch == (char)13) continue;
      ushort vk = ch == (char)10 ? (ushort)0x0D : (ch == (char)9 ? (ushort)0x09 : (ushort)0);
      ushort scan = vk == 0 ? (ushort)ch : (ushort)0;
      uint flags = vk == 0 ? 4u : 0u;
      inputs[n].type = 1; inputs[n].u.ki.wVk = vk; inputs[n].u.ki.wScan = scan; inputs[n].u.ki.dwFlags = flags; n++;
      inputs[n].type = 1; inputs[n].u.ki.wVk = vk; inputs[n].u.ki.wScan = scan; inputs[n].u.ki.dwFlags = flags | 2; n++;
    }
    for (int offset = 0; offset < n; offset += 48) {
      int size = Math.Min(48, n - offset);
      INPUT[] part = new INPUT[size];
      Array.Copy(inputs, offset, part, 0, size);
      SendInput((uint)size, part, Marshal.SizeOf(typeof(INPUT)));
      System.Threading.Thread.Sleep(4);
    }
  }
}
'@
  [CraftCodeNative]::SetProcessDPIAware() | Out-Null
  $req = ConvertFrom-Json $env:CRAFTCODE_COMPUTER_REQUEST
  $bounds = [System.Windows.Forms.SystemInformation]::VirtualScreen
  $scale = [Math]::Min(1.0, [Math]::Min(${IMAGE_MAX_EDGE}.0 / $bounds.Width, ${IMAGE_MAX_EDGE}.0 / $bounds.Height))
  $imageW = [int][Math]::Max(1, [Math]::Round($bounds.Width * $scale))
  $imageH = [int][Math]::Max(1, [Math]::Round($bounds.Height * $scale))
  function Get-Point([double]$x, [double]$y) {
    return @{ X = [int][Math]::Round($x / $scale) + $bounds.Left; Y = [int][Math]::Round($y / $scale) + $bounds.Top }
  }
  function Get-Cursor {
    $point = New-Object 'CraftCodeNative+POINT'
    [CraftCodeNative]::GetCursorPos([ref]$point) | Out-Null
    return @{ X = [int][Math]::Round(($point.X - $bounds.Left) * $scale); Y = [int][Math]::Round(($point.Y - $bounds.Top) * $scale) }
  }
  function Move-Pointer([double]$x, [double]$y) {
    $target = Get-Point $x $y
    [CraftCodeNative]::SetCursorPos($target.X, $target.Y) | Out-Null
  }
  function Get-ButtonFlags([string]$button) {
    switch ($button) {
      'right' { return @(0x0008, 0x0010) }
      'middle' { return @(0x0020, 0x0040) }
      default { return @(0x0002, 0x0004) }
    }
  }
  function Invoke-Step($step, [int]$index) {
    $out = @{ ok = $true; action = $step.action }
    switch ($step.action) {
      'screenshot' {
        $full = New-Object System.Drawing.Bitmap($bounds.Width, $bounds.Height)
        $graphics = [System.Drawing.Graphics]::FromImage($full)
        $graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
        $graphics.Dispose()
        if ($scale -lt 1.0) {
          $scaled = New-Object System.Drawing.Bitmap($imageW, $imageH)
          $scaledGraphics = [System.Drawing.Graphics]::FromImage($scaled)
          $scaledGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
          $scaledGraphics.DrawImage($full, 0, 0, $imageW, $imageH)
          $scaledGraphics.Dispose()
          $full.Dispose()
          $full = $scaled
        }
        $dir = Join-Path $env:TEMP 'craftcode-computer'
        New-Item -ItemType Directory -Force -Path $dir | Out-Null
        $file = Join-Path $dir 'screen.jpg'
        $full.Save($file, [System.Drawing.Imaging.ImageFormat]::Jpeg)
        $full.Dispose()
        $out.file = $file
        $out.width = $imageW
        $out.height = $imageH
        $out.cursor = Get-Cursor
        $out.text = "Screen captured at \${imageW}x\${imageH} pixels. Coordinates (0,0) are the top-left of this image."
      }
      'move' {
        if ($null -eq $step.x -or $null -eq $step.y) { throw "move needs both x and y." }
        Move-Pointer $step.x $step.y
        Start-Sleep -Milliseconds 40
        $out.cursor = Get-Cursor
        $out.text = "Mouse moved to ($($out.cursor.X), $($out.cursor.Y))."
      }
      'click' {
        $count = 1
        if ($null -ne $step.clicks) { $count = [int]$step.clicks }
        $buttonName = 'left'
        if ($null -ne $step.button) { $buttonName = [string]$step.button }
        $flags = Get-ButtonFlags $buttonName
        if ($null -ne $step.x -and $null -ne $step.y) { Move-Pointer $step.x $step.y; Start-Sleep -Milliseconds 40 }
        for ($i = 0; $i -lt $count; $i++) {
          [CraftCodeNative]::mouse_event($flags[0], 0, 0, 0, [UIntPtr]::Zero)
          Start-Sleep -Milliseconds 30
          [CraftCodeNative]::mouse_event($flags[1], 0, 0, 0, [UIntPtr]::Zero)
          Start-Sleep -Milliseconds 60
        }
        $out.cursor = Get-Cursor
        $out.text = "Clicked $buttonName $count time(s) at ($($out.cursor.X), $($out.cursor.Y))."
      }
      'drag' {
        if ($null -eq $step.x -or $null -eq $step.y -or $null -eq $step.toX -or $null -eq $step.toY) { throw "drag needs x, y, toX and toY." }
        $flags = Get-ButtonFlags $step.button
        Move-Pointer $step.x $step.y
        Start-Sleep -Milliseconds 50
        [CraftCodeNative]::mouse_event($flags[0], 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 40
        for ($i = 1; $i -le 16; $i++) {
          $t = $i / 16.0
          Move-Pointer ($step.x + ($step.toX - $step.x) * $t) ($step.y + ($step.toY - $step.y) * $t)
          Start-Sleep -Milliseconds 12
        }
        [CraftCodeNative]::mouse_event($flags[1], 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 40
        $out.cursor = Get-Cursor
        $out.text = "Dragged from ($($step.x), $($step.y)) to ($($step.toX), $($step.toY))."
      }
      'scroll' {
        if ($null -eq $step.amount) { throw "amount is required for scroll." }
        if ($null -ne $step.x -and $null -ne $step.y) { Move-Pointer $step.x $step.y; Start-Sleep -Milliseconds 40 }
        [CraftCodeNative]::mouse_event(0x0800, 0, 0, [int][Math]::Round([double]$step.amount * 120), [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 60
        $out.cursor = Get-Cursor
        $out.text = "Scrolled by $($step.amount) notch(es)."
      }
      'type' {
        if ($null -eq $step.text) { throw "text is required for type." }
        [CraftCodeNative]::TypeText([string]$step.text)
        Start-Sleep -Milliseconds 30
        $out.text = 'Wrote the text character by character into the focused window.'
      }
      'key' {
        if ([string]::IsNullOrWhiteSpace($step.keys)) { throw "keys is required for key." }
        $parts = $step.keys.ToLowerInvariant().Split('+')
        $prefix = ''
        for ($i = 0; $i -lt $parts.Length - 1; $i++) {
          switch ($parts[$i].Trim()) {
            'ctrl' { $prefix += '^' }
            'control' { $prefix += '^' }
            'alt' { $prefix += '%' }
            'shift' { $prefix += '+' }
            default { throw "Unsupported modifier: $($parts[$i]). Use ctrl, alt or shift." }
          }
        }
        $key = $parts[$parts.Length - 1].Trim()
        $named = @{
          'enter' = '{ENTER}'; 'return' = '{ENTER}'; 'tab' = '{TAB}'; 'esc' = '{ESC}'; 'escape' = '{ESC}';
          'space' = ' '; 'backspace' = '{BACKSPACE}'; 'delete' = '{DELETE}'; 'del' = '{DELETE}';
          'insert' = '{INSERT}'; 'home' = '{HOME}'; 'end' = '{END}'; 'pageup' = '{PGUP}'; 'pagedown' = '{PGDN}';
          'up' = '{UP}'; 'down' = '{DOWN}'; 'left' = '{LEFT}'; 'right' = '{RIGHT}';
          'f1' = '{F1}'; 'f2' = '{F2}'; 'f3' = '{F3}'; 'f4' = '{F4}'; 'f5' = '{F5}'; 'f6' = '{F6}';
          'f7' = '{F7}'; 'f8' = '{F8}'; 'f9' = '{F9}'; 'f10' = '{F10}'; 'f11' = '{F11}'; 'f12' = '{F12}'
        }
        $token = $named[$key]
        if ($null -eq $token) {
          if ($key.Length -eq 1) {
            if ('+^%~(){}[]'.Contains($key)) { $token = '{' + $key + '}' } else { $token = $key }
          } else { throw "Unknown key: $key." }
        }
        [System.Windows.Forms.SendKeys]::SendWait($prefix + $token)
        Start-Sleep -Milliseconds 100
        $out.text = "Pressed $($step.keys)."
      }
      'wait' {
        $waitMs = 250
        if ($null -ne $step.ms) { $waitMs = [int]$step.ms }
        Start-Sleep -Milliseconds $waitMs
        $out.text = "Waited $waitMs ms."
      }
      default { throw "Unknown action: $($step.action)." }
    }
    return $out
  }
  if ($req.action -eq 'batch') {
    $steps = @($req.steps)
    if ($steps.Count -eq 0) { throw 'batch needs at least one step.' }
    $texts = @()
    $last = $null
    for ($i = 0; $i -lt $steps.Count; $i++) {
      $step = $steps[$i]
      if ($null -eq $step.action) { throw "Step $($i + 1) needs an action." }
      try {
        $last = Invoke-Step $step $i
      } catch {
        throw "Step $($i + 1) failed: $($_.Exception.Message)"
      }
      $texts += $last.text
    }
    $result = @{ ok = $true; action = 'batch'; text = ($texts -join ' ') }
    if ($last.ContainsKey('file')) { $result.file = $last.file; $result.width = $last.width; $result.height = $last.height }
    if ($last.ContainsKey('cursor')) { $result.cursor = $last.cursor }
  } else {
    $result = Invoke-Step $req 0
  }
  if ($result.ContainsKey('cursor')) {
    $result.cursorX = $result.cursor.X
    $result.cursorY = $result.cursor.Y
    $result.Remove('cursor')
  }
  $result | ConvertTo-Json -Compress -Depth 4
} catch {
  @{ ok = $false; error = $_.Exception.Message } | ConvertTo-Json -Compress
}`

type ScriptRequest = {
  readonly action: string
  readonly button?: string
  readonly text?: string
  readonly keys?: string
  readonly x?: number
  readonly y?: number
  readonly toX?: number
  readonly toY?: number
  readonly clicks?: number
  readonly amount?: number
  readonly ms?: number
  readonly steps?: ReadonlyArray<StepInput>
}

type ScriptResult = {
  readonly ok: boolean
  readonly text?: string
  readonly error?: string
  readonly file?: string
  readonly width?: number
  readonly height?: number
  readonly cursorX?: number
  readonly cursorY?: number
}

function runPowerShell(request: ScriptRequest) {
  return Effect.tryPromise({
    try: () =>
      new Promise<string>((resolve, reject) => {
        execFile(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-STA",
            "-ExecutionPolicy",
            "Bypass",
            "-EncodedCommand",
            Buffer.from(powerShellScript, "utf16le").toString("base64"),
          ],
          {
            encoding: "utf8",
            timeout: SCRIPT_TIMEOUT_MS,
            maxBuffer: 1024 * 1024,
            windowsHide: true,
            env: { ...process.env, CRAFTCODE_COMPUTER_REQUEST: JSON.stringify(request) },
          },
          (error, stdout, stderr) => {
            if (error) {
              reject(new Error(stderr.trim() || stdout.trim() || error.message))
              return
            }
            resolve(stdout)
          },
        )
      }),
    catch: (error) => (error instanceof Error ? error : new Error(String(error))),
  })
}

function parseResult(stdout: string): ScriptResult {
  const line = stdout
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
    .at(-1)
  if (!line) throw new Error("PowerShell returned no output.")
  const result = JSON.parse(line) as ScriptResult
  if (!result.ok) throw new Error(result.error || "The computer action failed.")
  return result
}

function validateStep(step: StepInput | (typeof Input.Type), label: string): string | undefined {
  const prefix = label ? `${label}: ` : ""
  if (step.action === "move" && (step.x === undefined || step.y === undefined)) return `${prefix}move needs both x and y.`
  if ((step.x === undefined) !== (step.y === undefined)) return `${prefix}Give both x and y, or neither.`
  if (step.action === "drag" && (step.x === undefined || step.y === undefined || step.toX === undefined || step.toY === undefined))
    return `${prefix}drag needs x, y, toX and toY.`
  if (step.action === "scroll" && (step.amount === undefined || !Number.isFinite(step.amount)))
    return `${prefix}scroll needs a numeric amount in wheel notches.`
  if (step.action === "type" && !step.text) return `${prefix}type needs non-empty text.`
  if (step.action === "key" && !step.keys?.trim()) return `${prefix}key needs keys, such as enter or ctrl+c.`
  if (step.action === "wait" && (step.ms === undefined || !Number.isFinite(step.ms) || step.ms < 0))
    return `${prefix}wait needs ms, a number of milliseconds from 0 up.`
  return undefined
}

export const Plugin = {
  id: "opencode.tool.computer",
  effect: Effect.fn("ComputerTool.Plugin")(function* (ctx: Context) {
    const permission = yield* Permission.Service

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          options: { codemode: false },
          description,
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              if (process.platform !== "win32")
                return yield* new ToolFailure({ message: "Computer control is only available on Windows right now." })

              const steps = input.action === "batch" ? (input.steps ?? []) : []
              if (input.action === "batch") {
                if (steps.length === 0) return yield* new ToolFailure({ message: "batch needs at least one step in steps." })
                if (steps.length > MAX_BATCH_STEPS)
                  return yield* new ToolFailure({ message: `batch accepts at most ${MAX_BATCH_STEPS} steps.` })
                for (const [index, step] of steps.entries()) {
                  const problem = validateStep(step, `Step ${index + 1}`)
                  if (problem) return yield* new ToolFailure({ message: problem })
                }
              } else {
                const problem = validateStep(input, "")
                if (problem) return yield* new ToolFailure({ message: problem })
              }

              yield* permission.assert({
                action: name,
                resources: input.action === "batch" ? steps.map((step) => step.action) : [input.action],
                save: ["*"],
                metadata: { input },
                ...Permission.invocation(context),
              })

              const request: ScriptRequest = {
                action: input.action,
                ...(input.x === undefined ? {} : { x: input.x }),
                ...(input.y === undefined ? {} : { y: input.y }),
                ...(input.toX === undefined ? {} : { toX: input.toX }),
                ...(input.toY === undefined ? {} : { toY: input.toY }),
                ...(input.button === undefined ? {} : { button: input.button }),
                ...(input.clicks === undefined ? {} : { clicks: input.clicks }),
                ...(input.amount === undefined ? {} : { amount: input.amount }),
                ...(input.text === undefined ? {} : { text: input.text }),
                ...(input.keys === undefined ? {} : { keys: input.keys }),
                ...(input.ms === undefined ? {} : { ms: input.ms }),
                ...(input.action === "batch" ? { steps } : {}),
              }

              const stdout = yield* runPowerShell(request)
              const result = yield* Effect.try({
                try: () => parseResult(stdout),
                catch: (error) =>
                  new ToolFailure({
                    message: error instanceof Error ? error.message : String(error),
                  }),
              })

              if (!result.file) {
                const text = result.text || "Done."
                return {
                  output: text,
                  content: text,
                  metadata: { cursorX: result.cursorX ?? null, cursorY: result.cursorY ?? null },
                }
              }

              const bytes = yield* Effect.tryPromise({
                try: () => readFile(result.file || ""),
                catch: (error) => new ToolFailure({ message: `Could not read the screenshot: ${error}` }),
              })
              const summary = `${result.text || "Screenshot captured."} Cursor at (${result.cursorX ?? 0}, ${result.cursorY ?? 0}).`
              return {
                output: summary,
                content: [
                  { type: "text" as const, text: summary },
                  {
                    type: "file" as const,
                    uri: `data:image/jpeg;base64,${bytes.toString("base64")}`,
                    mime: "image/jpeg",
                    name: "screen.jpg",
                  },
                ],
                metadata: {
                  width: result.width ?? null,
                  height: result.height ?? null,
                  cursorX: result.cursorX ?? null,
                  cursorY: result.cursorY ?? null,
                },
              }
            }).pipe(Effect.mapError((error) => (error instanceof ToolFailure ? error : new ToolFailure({ message: `Unable to control the computer: ${error}` })))),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
