<p align="center">
  <a href="https://craftcode-website.onrender.com">
    <img src=".github/assets/craftcode-lockup.svg" alt="CraftCode" width="420">
  </a>
</p>
<p align="center"><strong>Crea con intenciÃ³n.</strong></p>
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

### 安装

```bash
# CraftCode for Windows x64
# Installer
https://github.com/MEMECRAFT12126/CraftCode/releases/download/craftcode-auto/craftcode-desktop-win-x64.exe

# Portable ZIP
https://github.com/MEMECRAFT12126/CraftCode/releases/download/craftcode-auto/craftcode-desktop-win-x64-portable.zip
```

> [!TIP]
> 安装前请先移除 0.1.x 之前的旧版本。

### 桌面应用程序 (BETA)

CraftCode 也提供桌面版应用。可从 [CraftCode.ai/download](https://craftcode-website.onrender.com/download) 下载。

| 平台                  | 下载文件                           |
| --------------------- | ---------------------------------- |
| macOS (Apple Silicon) | `craftcode-desktop-mac-arm64.dmg`   |
| macOS (Intel)         | `craftcode-desktop-mac-x64.dmg`     |
| Windows               | `craftcode-desktop-win-x64.exe`     |
| Linux                 | `.deb`、`.rpm` 或 AppImage         |

```bash
# macOS (Homebrew Cask)
# CraftCode ships as an installer or portable ZIP for Windows x64
```

#### 安装目录

安装脚本将 CraftCode 安装到 `$HOME/.craftcode/bin`。

### Agents

CraftCode 内置两种 Agent，可用 `Tab` 键快速切换：

- **build** - 默认模式，具备完整权限，适合开发工作
- **plan** - 只读模式，适合代码分析与探索
  - 默认拒绝修改文件
  - 运行 bash 命令前会询问
  - 便于探索未知代码库或规划改动

另外还包含一个 **general** 子 Agent，用于复杂搜索和多步任务，内部使用，也可在消息中输入 `@general` 调用。

了解更多 [Agents](https://craftcode-website.onrender.com/docs/agents) 相关信息。

### 文档

更多配置说明请查看我们的 [**官方文档**](https://craftcode-website.onrender.com/docs)。

### 参与贡献

如有兴趣贡献代码，请在提交 PR 前阅读 [贡献指南 (Contributing Docs)](./CONTRIBUTING.md)。

### 基于 CraftCode 进行开发

如果你在项目名中使用了 “CraftCode”（如 “CraftCode-dashboard” 或 “CraftCode-mobile”），请在 README 里注明该项目不是 CraftCode 团队官方开发，且不存在隶属关系。

---

**加入我们的社区** [飞书](https://applink.feishu.cn/client/chat/chatter/add_by_link?link_token=a53kb082-3aff-41fb-b412-b3e669334f16&qr_code=true) | [X.com](https://craftcode-website.onrender.com)
