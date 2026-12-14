# CraftCode

CraftCode is a modified desktop build of [opencode](https://github.com/anomalyco/opencode), the open source coding agent originally developed by Anomaly Innovations, Inc.

This repository keeps the upstream source history and attribution. CraftCode changes the desktop packaging and visible application identity to `CraftCode`; it does not claim ownership of opencode or Anomaly Innovations, Inc.'s trademarks, and it is not endorsed by them.

## Windows development build

Requirements:

- Windows x64
- Git
- Node.js 24
- Bun 1.4.4 (`npm install -g bun@1.4.4`)

Build the CLI, the desktop bundle and the packaged app:

```powershell
git clone https://github.com/anomalyco/opencode.git CraftCode
cd CraftCode
git switch -c craftcode-rebrand
bun install

$env:OPENCODE_CHANNEL = "craftcode"
$env:OPENCODE_TARGET = "windows-x64-baseline"

bun run --cwd packages/cli build -- --skip-install
bun run --cwd packages/desktop build
bun run --cwd packages/desktop pack
```

`OPENCODE_CHANNEL=craftcode` is intentional: it keeps the local service in `~/.local/state/opencode/service-craftcode.json`, separate from upstream OpenCode services. Both the desktop and CLI builds must use the same channel.

`pack` writes:

```text
dist\desktop\app\CraftCode.exe
dist\desktop\craftcode-desktop-win-x64.exe
```

The unpacked output is not a single-file portable executable. It must remain beside its `resources` directory. The development build is unsigned and may trigger Windows SmartScreen.

## Current verified Windows artifacts

CLI version: `0.0.0-craftcode-202612091927`

```text
packages\desktop\dist\craftcode-account\win-unpacked\CraftCode.exe
packages\desktop\dist\craftcode-account-installer\craftcode-desktop-win-x64.exe
```

Installer SHA-256:

```text
102F36B350A6D892E5AD8DEEBF2BD10A3CF4882AB2F6A62B70278482C5968FD2
```

Portable ZIP SHA-256:

```text
1055A8F6CCAA663EA5B529FE4EAFF892BA97C0AF735905558D51FBBA5E342098
```

Portable size: 349,963,545 bytes. Extract it and keep `CraftCode.exe` beside `resources\`.

The website copies at `services\craftcode-website\public\downloads\` and the built files at `services\craftcode-website\dist\downloads\` have the same two hashes.

## Private website upload

The built website is `services\craftcode-website\dist`. It is `noindex` and includes installer plus portable download metadata. A private link is not access control: keep it on a host with authentication, or serve it only from your own private infrastructure.

## Package while the current build is running

`pack` removes its output directories, so Windows cannot replace a running `CraftCode.exe`. To package a new build without closing the running app, run `electron-builder` yourself with separate output directories:

```powershell
$env:OPENCODE_CHANNEL = "craftcode"
$env:OPENCODE_TARGET = "windows-x64"

bun run --cwd packages/desktop build

bunx --cwd packages/desktop electron-builder --win --x64 --publish never `
  --config packages/desktop/electron-builder.config.ts --dir `
  '-c.directories.output=dist/craftcode-account'

bunx --cwd packages/desktop electron-builder --win --x64 --publish never `
  --config packages/desktop/electron-builder.config.ts `
  --prepackaged packages/desktop/dist/craftcode-account/win-unpacked `
  '-c.directories.output=dist/craftcode-account-installer'
```

That command writes the unpacked app and the installer to the `packages/desktop/dist` paths under those names. Keep at least about 1.5 GB free while packaging.

## Official CraftCode logo

The website lockup and mark live in:

```text
services\craftcode-website\public\brand.svg
services\craftcode-website\public\brand-lockup.svg
```

The desktop and web UI use the shared official component at:

```text
packages\ui\src\components\logo.tsx
```

The binary desktop icon sources live in:

```text
packages\desktop\icons
```

## Freebuff account access

Freebuff connects through the official Freebuff account sign-in flow. CraftCode opens `https://freebuff.com/login` in the system browser, stores the resulting account token as an OAuth credential, and uses the account as the provider connection. It does not ask for a Freebuff Developer API key.

CraftCode respects the access Freebuff allows that account. It does not claim Freebuff's official-client-only free access and does not ask third parties to bypass Freebuff restrictions.

## Website and Render

The public landing page lives in `services/craftcode-website`. It is a static Vite site with no backend, credentials, or tracking.

```powershell
cd services\craftcode-website
npm ci --workspaces=false
npm run dev
npm run build
```

The production output is `services/craftcode-website/dist`. `render.yaml` in the repository root configures a Render static site. Set `CRAFTCODE_DOWNLOAD_URL` in Render to a public release asset URL instead of committing the installer:

```powershell
$env:CRAFTCODE_DOWNLOAD_URL = "https://github.com/<owner>/<repo>/releases/download/<tag>/CraftCode-win-x64.exe"
npm run build
```

The local installer used for the current build is:

```text
packages\desktop\dist\craftcode-account-installer\craftcode-desktop-win-x64.exe
```

The website serves the same file from `services/craftcode-website/public/downloads/CraftCode-win-x64.exe`, and both are ignored by Git so the installer is never committed to a normal branch.

See `services/craftcode-website/README.md` for the release and deployment workflow.

## License and attribution

CraftCode is distributed under the MIT License. See `LICENSE`. The original copyright and license notices remain intact. The About screen credits the upstream opencode contributors.