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

CLI version: `0.0.0-craftcode-rebrand-202612160031`

```text
packages\desktop\dist\win-unpacked\CraftCode.exe
packages\desktop\dist\craftcode-desktop-win-x64.exe
```

Installer SHA-256:

```text
8c3dee46bbb2b39dc228b3f51fbf222abc5d3ad62a313dd94e7d697cc91ad2b2
```

Portable ZIP SHA-256:

```text
2f4966ced8ffe53c0ed673d5806525838395960d57051e839079778116f816fe
```

Portable size: 359,507,661 bytes. Extract it and keep `CraftCode.exe` beside `resources\`.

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

### Mobile access

CraftCode can be controlled remotely from your mobile device using the [OpenCode Mobile](https://opencode.ai/mobile) app:

- **iOS:** [App Store](https://apps.apple.com/us/app/opencode/id6788226734)
- **Android:** [Google Play](https://play.google.com/store/apps/details?id=ai.opencode.mobilecode)

**Important requirement:** For AI models to work, your PC must be powered on with the gateway service running. If you power off your PC, the app opens but models won't respond. This is not a cloud server—it's a remote control for your own machine.

#### Setting up 24/7 access

To use CraftCode from your mobile device continuously, set up a supervisor to keep the service running:

- **Windows:** Use NSSM (`nssm install CraftCodeGateway`) or Task Scheduler with "Restart on failure"
- **Linux/macOS:** Use systemd, PM2, or Docker
- **Docker example:**

```dockerfile
# Run CraftCode in a container with port forwarding
docker run -d --restart unless-stopped \
  -p 5150:5150 \
  -v $HOME/.local/state:/home/craftcode/.local/state \
  --name craftcode-gateway \
  craftcode-desktop-win-x64-portable.zip
```

#### Mobile pairing instructions

1. On your PC, run: `opencode pair --remote`
2. On your mobile device, open the CraftCode app
3. Scan the QR code or paste the link into the app
4. The session will last 30 days

### Persistent pairing sessions

Mobile pairing sessions are persisted to disk and survive app restarts. Expired sessions (older than 30 days) are automatically cleaned up. The service setting (`remote: true`) is also persisted, so the tunnel configuration remains available.

The local installer used for the current build is:

```text
packages\desktop\dist\craftcode-account-installer\craftcode-desktop-win-x64.exe
```

The website serves the same file from `services/craftcode-website/public/downloads/CraftCode-win-x64.exe`, and both are ignored by Git so the installer is never committed to a normal branch.

See `services/craftcode-website/README.md` for the release and deployment workflow.

## License and attribution

CraftCode is distributed under the MIT License. See `LICENSE`. The original copyright and license notices remain intact. The About screen credits the upstream opencode contributors.