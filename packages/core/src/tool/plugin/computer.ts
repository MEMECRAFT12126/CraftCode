export * as ComputerTool from "./computer.js"

import { execFile } from "node:child_process"
import { readFile } from "node:fs/promises"
import { ToolFailure } from "@opencode/ai/effect"
import type { Context } from "@opencode/plugin/effect/plugin"
import { Effect, Schema } from "effect"
import { Permission } from "../../permission.js"

export const name = "computer"

const IMAGE_MAX_EDGE = 1600
const SCRIPT_TIMEOUT_MS = 30_000

export const description = `Control this computer's real mouse and keyboard, and view the screen.

Actions:
- screenshot: capture the whole screen and return it as an image. Start with this, and take a new screenshot after actions that change what is on screen.
- move: move the mouse pointer to (x, y).
- click: click at (x, y), or where the pointer is when x and y are omitted. Optional button (left, right, middle) and clicks (1 to 5).
- drag: press the button at (x, y), drag to (toX, toY), and release.
- scroll: scroll at (x, y), or where the pointer is when x and y are omitted. amount is in wheel notches: positive scrolls up, negative scrolls down.
- type: type text into the focused window. It pastes through the clipboard, so it replaces the clipboard content.
- key: press a key or key combination, such as "enter", "tab", "esc", "ctrl+c", "ctrl+v", "alt+tab", "ctrl+shift+s" or "f5". Modifiers: ctrl, alt, shift.

Coordinates use the screenshot's pixel grid: (0, 0) is the top-left of the returned screenshot image. The screen is scaled down to at most ${IMAGE_MAX_EDGE} pixels on its longest side; always use the width and height reported by the latest screenshot and measure from that image. The virtual screen includes every monitor.

The pointer stays under the user's control. Do not click destructive buttons, confirm payments, send messages, or close unsaved work without asking the user first.`

export const Input = Schema.Struct({
  action: Schema.Literals(["screenshot", "move", "click", "drag", "scroll", "type", "key"]).annotate({
    description: "The computer action to perform.",
  }),
  x: Schema.optionalKey(Schema.Number).annotate({
    description: "Horizontal coordinate in screenshot pixels, from the left edge (0 to screenshot width).",
  }),
  y: Schema.optionalKey(Schema.Number).annotate({
    description: "Vertical coordinate in screenshot pixels, from the top edge (0 to screenshot height).",
  }),
  toX: Schema.optionalKey(Schema.Number).annotate({ description: "Drag end horizontal coordinate in screenshot pixels." }),
  toY: Schema.optionalKey(Schema.Number).annotate({ description: "Drag end vertical coordinate in screenshot pixels." }),
  button: Schema.optionalKey(Schema.Literals(["left", "right", "middle"])).annotate({
    description: "Mouse button for click and drag. Defaults to left.",
  }),
  clicks: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 5 }))).annotate({
    description: "How many times to click for click. Defaults to 1.",
  }),
  amount: Schema.optionalKey(Schema.Number).annotate({
    description: "Scroll wheel notches for scroll. Positive scrolls up, negative scrolls down.",
  }),
  text: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(4000))).annotate({
    description: "Text to type into the focused window for the type action.",
  }),
  keys: Schema.optionalKey(Schema.String).annotate({
    description: "Key or key combination for the key action, such as enter, tab, ctrl+c or alt+tab.",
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
  $result = @{ ok = $true; action = $req.action }
  switch ($req.action) {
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
      $file = Join-Path $dir 'screen.png'
      $full.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
      $full.Dispose()
      $result.file = $file
      $result.width = $imageW
      $result.height = $imageH
      $result.cursor = Get-Cursor
      $result.text = "Screen captured at \${imageW}x\${imageH} pixels. Coordinates (0,0) are the top-left of this image."
    }
    'move' {
      if ($null -eq $req.x -or $null -eq $req.y) { throw 'x and y are required for move.' }
      Move-Pointer $req.x $req.y
      Start-Sleep -Milliseconds 40
      $result.cursor = Get-Cursor
      $result.text = "Mouse moved to ($($result.cursor.X), $($result.cursor.Y))."
    }
    'click' {
      $count = 1
      if ($null -ne $req.clicks) { $count = [int]$req.clicks }
      $buttonName = 'left'
      if ($null -ne $req.button) { $buttonName = [string]$req.button }
      $flags = Get-ButtonFlags $buttonName
      if ($null -ne $req.x -and $null -ne $req.y) { Move-Pointer $req.x $req.y; Start-Sleep -Milliseconds 40 }
      for ($i = 0; $i -lt $count; $i++) {
        [CraftCodeNative]::mouse_event($flags[0], 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 30
        [CraftCodeNative]::mouse_event($flags[1], 0, 0, 0, [UIntPtr]::Zero)
        Start-Sleep -Milliseconds 60
      }
      $result.cursor = Get-Cursor
      $result.text = "Clicked $buttonName $count time(s) at ($($result.cursor.X), $($result.cursor.Y))."
    }
    'drag' {
      if ($null -eq $req.x -or $null -eq $req.y -or $null -eq $req.toX -or $null -eq $req.toY) { throw 'x, y, toX and toY are required for drag.' }
      $flags = Get-ButtonFlags $req.button
      Move-Pointer $req.x $req.y
      Start-Sleep -Milliseconds 50
      [CraftCodeNative]::mouse_event($flags[0], 0, 0, 0, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 40
      for ($i = 1; $i -le 16; $i++) {
        $t = $i / 16.0
        Move-Pointer ($req.x + ($req.toX - $req.x) * $t) ($req.y + ($req.toY - $req.y) * $t)
        Start-Sleep -Milliseconds 12
      }
      [CraftCodeNative]::mouse_event($flags[1], 0, 0, 0, [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 40
      $result.cursor = Get-Cursor
      $result.text = "Dragged from ($($req.x), $($req.y)) to ($($req.toX), $($req.toY))."
    }
    'scroll' {
      if ($null -eq $req.amount) { throw 'amount is required for scroll.' }
      if ($null -ne $req.x -and $null -ne $req.y) { Move-Pointer $req.x $req.y; Start-Sleep -Milliseconds 40 }
      [CraftCodeNative]::mouse_event(0x0800, 0, 0, [int][Math]::Round([double]$req.amount * 120), [UIntPtr]::Zero)
      Start-Sleep -Milliseconds 60
      $result.cursor = Get-Cursor
      $result.text = "Scrolled by $($req.amount) notch(es)."
    }
    'type' {
      if ($null -eq $req.text) { throw 'text is required for type.' }
      [System.Windows.Forms.Clipboard]::SetText([string]$req.text)
      Start-Sleep -Milliseconds 150
      [System.Windows.Forms.SendKeys]::SendWait('^v')
      Start-Sleep -Milliseconds 150
      $result.text = 'Typed the text into the focused window.'
    }
    'key' {
      if ([string]::IsNullOrWhiteSpace($req.keys)) { throw 'keys is required for key.' }
      $parts = $req.keys.ToLowerInvariant().Split('+')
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
      $result.text = "Pressed $($req.keys)."
    }
    default { throw "Unknown action: $($req.action)." }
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

              if (input.action === "move" && (input.x === undefined || input.y === undefined))
                return yield* new ToolFailure({ message: "move needs both x and y." })
              if ((input.x === undefined) !== (input.y === undefined))
                return yield* new ToolFailure({ message: "Give both x and y, or neither." })
              if (input.action === "drag" && (input.x === undefined || input.y === undefined || input.toX === undefined || input.toY === undefined))
                return yield* new ToolFailure({ message: "drag needs x, y, toX and toY." })
              if (input.action === "scroll" && (input.amount === undefined || !Number.isFinite(input.amount)))
                return yield* new ToolFailure({ message: "scroll needs a numeric amount in wheel notches." })
              if (input.action === "type" && !input.text)
                return yield* new ToolFailure({ message: "type needs non-empty text." })
              if (input.action === "key" && !input.keys?.trim())
                return yield* new ToolFailure({ message: "key needs keys, such as enter or ctrl+c." })

              yield* permission.assert({
                action: name,
                resources: [input.action],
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
              }

              const stdout = yield* runPowerShell(request)
              const result = yield* Effect.try({
                try: () => parseResult(stdout),
                catch: (error) =>
                  new ToolFailure({
                    message: error instanceof Error ? error.message : String(error),
                  }),
              })

              if (input.action !== "screenshot") {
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
                    uri: `data:image/png;base64,${bytes.toString("base64")}`,
                    mime: "image/png",
                    name: "screen.png",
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
