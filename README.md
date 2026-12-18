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

### Mobile access

CraftCode can be controlled remotely from your mobile device using the [OpenCode Mobile](https://opencode.ai/mobile) app:

- **iOS:** [App Store](https://apps.apple.com/us/app/opencode/id6788226734)
- **Android:** [Google Play](https://play.google.com/store/apps/details?id=ai.opencode.mobilecode)

**Important:** For models to work, your PC must be powered on with the gateway service running. If you power off your PC, the app opens but models won't respond. This is not a cloud server—it's a remote control for your own machine.

Consider setting up a 24/7 supervisor (systemd, PM2, Docker, or NSSM) to keep the service running continuously. See the [website](https://craftcode-website.onrender.com/mobile) for detailed pairing instructions.

### Documentation

For more information on configuring CraftCode, see the docs in `services/site`.

### Contributing

If you're interested in contributing to CraftCode, please read our [contributing docs](./CONTRIBUTING.md) before submitting a pull request.

### Build notes

Build and attribution notes live in [CRAFTCODE.md](./CRAFTCODE.md).

---

**CraftCode** - diseñado para crear con intención.

**Comunidad:** [Discord](https://discord.gg/sSuHU6wWQ7)