# CraftCode private updates

CraftCode desktop uses the existing Electron-updater flow. It is disabled unless the packaged app has `resources/app-update.yml`.

## Update feed

The feed is configured in `packages/desktop/electron-builder.config.ts`. Default provider is private GitHub Releases:

```text
provider: github
owner: MEMECRAFT12126
repo: CraftCode
private: true
tag: craftcode-auto
```

Current published version:

```text
0.0.0-craftcode-202612091927
```

Installer:

```text
packages\desktop\dist\craftcode-account-installer\craftcode-desktop-win-x64.exe
```

Installer SHA-256:

```text
075D91574DFA60640079DECFA931122A20E5B8BC1135F1C63987D85FBA5F976E
```

The unpacked app under `win-unpacked` disables the updater because Electron-updater only runs in packaged builds. Test updates with the final installer.

A private GitHub release requires a read token on the user machine:

```powershell
$env:GH_TOKEN = "<github-token>"
```

Start CraftCode after setting it. For local testing without a token, point the app at a generic feed:

```powershell
$env:CRAFTCODE_UPDATE_URL = "http://127.0.0.1:4174/downloads/"
```

The built app then checks:

```text
<CRAFTCODE_UPDATE_URL>latest.yml
<CRAFTCODE_UPDATE_URL>craftcode-desktop-win-x64.exe
<CRAFTCODE_UPDATE_URL>craftcode-desktop-win-x64.exe.blockmap
```

## Build and publish an update

1. Build the CLI:

```powershell
$env:OPENCODE_CHANNEL = "craftcode"
$env:OPENCODE_TARGET = "windows-x64-baseline"
bun run --cwd packages/cli build -- --skip-install
```

2. Build the desktop app:

```powershell
$env:OPENCODE_CHANNEL = "craftcode"
$env:OPENCODE_TARGET = "windows-x64"
bun run --cwd packages/desktop build
```

3. Package the update installer:

```powershell
$env:OPENCODE_CHANNEL = "craftcode"
$env:OPENCODE_TARGET = "windows-x64"
bunx --cwd packages/desktop electron-builder --win --x64 --publish never --config packages/desktop/electron-builder.config.ts --prepackaged packages/desktop/dist/craftcode-account/win-unpacked -c.directories.output=dist/craftcode-account-installer
```

4. Publish the generated `latest.yml`, installer and blockmap to GitHub Releases:

```powershell
$env:CRAFTCODE_GITHUB_TOKEN = "<github-token-with-repo-scope>"
bun run --cwd packages/desktop release:update
```

The release script reuses the `craftcode-auto` release tag and replaces those assets on every run, so each update can be checked by the installed app. It uploads the new files under a staging name first and swaps them into the release only after every upload completes. If an upload fails, the previous feed stays live.

## Local testing feed

To test the updater without GitHub access:

1. Build with `CRAFTCODE_UPDATE_URL=http://127.0.0.1:4174/downloads/`.
2. Copy these files into the website download folder:

```text
latest.yml
craftcode-desktop-win-x64.exe
craftcode-desktop-win-x64.exe.blockmap
```

3. Serve the website:

```powershell
bun run --cwd services/craftcode-website preview
```

The installed app checks for updates from that local URL. For a real private deployment, replace this with an authenticated or non-public feed you control.