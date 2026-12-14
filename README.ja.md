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

### インストール

```bash
# CraftCode for Windows x64
# Installer
https://github.com/MEMECRAFT12126/CraftCode/releases/download/craftcode-auto/craftcode-desktop-win-x64.exe

# Portable ZIP
https://github.com/MEMECRAFT12126/CraftCode/releases/download/craftcode-auto/craftcode-desktop-win-x64-portable.zip
```

> [!TIP]
> インストール前に 0.1.x より古いバージョンを削除してください。

### デスクトップアプリ (BETA)

CraftCode はデスクトップアプリとしても利用できます。[CraftCode.ai/download](https://craftcode-website.onrender.com/download) からダウンロードしてください。

| プラットフォーム      | ダウンロード                       |
| --------------------- | ---------------------------------- |
| macOS (Apple Silicon) | `craftcode-desktop-mac-arm64.dmg`   |
| macOS (Intel)         | `craftcode-desktop-mac-x64.dmg`     |
| Windows               | `craftcode-desktop-win-x64.exe`     |
| Linux                 | `.deb`、`.rpm`、または AppImage    |

```bash
# macOS (Homebrew)
# CraftCode ships as an installer or portable ZIP for Windows x64
```

#### インストールディレクトリ

インストールスクリプトは、CraftCode を `$HOME/.craftcode/bin` にインストールします。

### Agents

CraftCode には組み込みの Agent が2つあり、`Tab` キーで切り替えられます。

- **build** - デフォルト。開発向けのフルアクセス Agent
- **plan** - 分析とコード探索向けの読み取り専用 Agent
  - デフォルトでファイル編集を拒否
  - bash コマンド実行前に確認
  - 未知のコードベース探索や変更計画に最適

また、複雑な検索やマルチステップのタスク向けに **general** サブ Agent も含まれています。
内部的に使用されており、メッセージで `@general` と入力して呼び出せます。

[agents](https://craftcode-website.onrender.com/docs/agents) の詳細はこちら。

### ドキュメント

CraftCode の設定については [**ドキュメント**](https://craftcode-website.onrender.com/docs) を参照してください。

### コントリビュート

CraftCode に貢献したい場合は、Pull Request を送る前に [contributing docs](./CONTRIBUTING.md) を読んでください。

### CraftCode の上に構築する

CraftCode に関連するプロジェクトで、名前に "CraftCode"（例: "CraftCode-dashboard" や "CraftCode-mobile"）を含める場合は、そのプロジェクトが CraftCode チームによって作られたものではなく、いかなる形でも関係がないことを README に明記してください。

---

**コミュニティに参加** [Discord](https://https://craftcode-website.onrender.com) | [X.com](https://craftcode-website.onrender.com)
