<p align="center">
  <a href="https://craftcode-website.onrender.com">
    <img src=".github/assets/craftcode-lockup.svg" alt="CraftCode" width="420">
  </a>
</p>

<p align="center"><strong>Crea con intención.</strong></p>

<p align="center">CraftCode is a desktop application for AI-assisted coding: a local service, isolated project workspaces, and your choice of models and providers.</p>

<p align="center">
  <a href="https://github.com/MEMECRAFT12126/CraftCode/releases/tag/craftcode-auto"><img alt="Download" src="https://img.shields.io/badge/download-craftcode--auto-blue?style=flat-square" /></a>
  <a href="https://craftcode-website.onrender.com"><img alt="Website" src="https://img.shields.io/badge/website-craftcode-black?style=flat-square" /></a>
</p>

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh.md">简体中文</a> |
  <a href="README.zht.md">繁體中文</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.it.md">Italiano</a> |
  <a href="README.da.md">Dansk</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.pl.md">Polski</a> |
  <a href="README.ru.md">Русский</a> |
  <a href="README.bs.md">Bosanski</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.no.md">Norsk</a> |
  <a href="README.br.md">Português (Brasil)</a> |
  <a href="README.th.md">ไทย</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.uk.md">Українська</a> |
  <a href="README.bn.md">বাংলা</a> |
  <a href="README.gr.md">Ελληνικά</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

[![CraftCode Terminal UI](services/site/public/v1/docs/assets/lander/screenshot.png)](https://craftcode-website.onrender.com)

---

### Download

CraftCode ships as a Windows x64 desktop application in two formats: a one-step NSIS installer and a portable ZIP. Both include the local service, so nothing else has to be installed.

| Platform  | Download                            |
| --------- | ---------------------------------- |
| Windows   | `craftcode-desktop-win-x64.exe`    |

- **Installer:** [craftcode-desktop-win-x64.exe](https://github.com/MEMECRAFT12126/CraftCode/releases/download/craftcode-auto/craftcode-desktop-win-x64.exe)
- **Portable:** [craftcode-desktop-win-x64-portable.zip](https://github.com/MEMECRAFT12126/CraftCode/releases/download/craftcode-auto/craftcode-desktop-win-x64-portable.zip)
- Website: [craftcode-website.onrender.com](https://craftcode-website.onrender.com)

> [!TIP]
> The development build is unsigned, so Windows may show a SmartScreen warning. Check the origin before installing.

### Agents

CraftCode includes two built-in agents you can switch between with the `Tab` key.

- **build** - Default, full-access agent for development work
- **plan** - Read-only agent for analysis and code exploration
  - Denies file edits by default
  - Asks permission before running bash commands
  - Ideal for exploring unfamiliar codebases or planning changes

Also included is a **general** subagent for complex searches and multistep tasks.
This is used internally and can be invoked using `@general` in messages.

### Local models

CraftCode can run against a local model server. The portable bundle includes three CraftCode models that load one at a time, which suits a machine with limited RAM:

- **Meme Flash V1.0** - completion and short code fragments
- **Noryx Small** - analysis, debugging and bounded refactoring
- **Pollo Frito** - explanations, algorithms and technical design

It can also use remote providers by API key. See the website for setup instructions.

### Connect from the web or mobile

Pair a browser or the official [OpenCode Mobile app](https://opencode.ai/mobile) with CraftCode sessions:

1. On the PC, run `opencode pair --remote` and accept the remote-access prompt if asked.
2. To use the web interface, open the one-time link printed in the terminal in a browser. To use a phone, install the app from the [App Store](https://apps.apple.com/us/app/opencode/id6788226734) or [Google Play](https://play.google.com/store/apps/details?id=ai.opencode.mobilecode), then scan the QR code or paste the link.
3. The link expires after 5 minutes; after pairing, the mobile credential lasts up to 30 days and remains valid after a gateway restart, so you can reconnect without pairing again.

> **Your PC must stay powered on and the CraftCode gateway must be running for models to respond.** If the PC is off, the mobile app may open but models will not respond. This is not a cloud server; Mobile is a remote control for your own machine.

For continuous access, run the gateway under a supervisor at user logon and configure it to restart after a crash. On Windows, the repository includes a Task Scheduler watchdog under [`scripts/windows`](scripts/windows). Register it for your Windows user with:

```powershell
.\scripts\windows\Install-CraftCodeWatchdog.ps1
```

NSSM is another option. On Linux/macOS, use systemd, PM2, or Docker. The watchdog uses the signed-in user's existing provider credentials and does not enable remote access; pair with `--remote` yourself and approve its prompt first. It checks the pairing endpoint, retries recovery up to 3 times, and writes logs to `%LOCALAPPDATA%\CraftCode\logs\gateway-watchdog.log`.

See the [Mobile section on the website](https://craftcode-website.onrender.com/#mobile) for details.

### Documentation

For more information on configuring CraftCode, see the docs in `services/site`.

### Contributing

If you're interested in contributing to CraftCode, please read our [contributing docs](./CONTRIBUTING.md) before submitting a pull request.

### Build notes

Build and attribution notes live in [CRAFTCODE.md](./CRAFTCODE.md).

---

**CraftCode** - diseñado para crear con intención.

**Comunidad:** [Discord](https://discord.gg/sSuHU6wWQ7)