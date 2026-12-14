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

### ইনস্টলেশন (Installation)

```bash
# CraftCode for Windows x64
# Installer
https://github.com/MEMECRAFT12126/CraftCode/releases/download/craftcode-auto/craftcode-desktop-win-x64.exe

# Portable ZIP
https://github.com/MEMECRAFT12126/CraftCode/releases/download/craftcode-auto/craftcode-desktop-win-x64-portable.zip
```

> [!TIP]
> ইনস্টল করার আগে ০.১.x এর চেয়ে পুরোনো ভার্সনগুলো মুছে ফেলুন।

### ডেস্কটপ অ্যাপ (BETA)

CraftCode ডেস্কটপ অ্যাপ্লিকেশন হিসেবেও উপলব্ধ। [CraftCode.ai/download](https://craftcode-website.onrender.com/download) থেকে ডাউনলোড করুন।

| প্ল্যাটফর্ম           | ডাউনলোড                            |
| --------------------- | ---------------------------------- |
| macOS (Apple Silicon) | `craftcode-desktop-mac-arm64.dmg`   |
| macOS (Intel)         | `craftcode-desktop-mac-x64.dmg`     |
| Windows               | `craftcode-desktop-win-x64.exe`     |
| Linux                 | `.deb`, `.rpm`, or `.AppImage`     |

```bash
# macOS (Homebrew)
# CraftCode ships as an installer or portable ZIP for Windows x64
```

#### ইনস্টলেশন ডিরেক্টরি (Installation Directory)

ইনস্টল স্ক্রিপ্টটি `$HOME/.craftcode/bin`-এ CraftCode ইনস্টল করে।

### এজেন্টস (Agents)

CraftCode এ দুটি বিল্ট-ইন এজেন্ট রয়েছে যা আপনি `Tab` কি(key) দিয়ে পরিবর্তন করতে পারবেন।

- **build** - ডিফল্ট, ডেভেলপমেন্টের কাজের জন্য সম্পূর্ণ অ্যাক্সেসযুক্ত এজেন্ট
- **plan** - বিশ্লেষণ এবং কোড এক্সপ্লোরেশনের জন্য রিড-ওনলি এজেন্ট
  - ডিফল্টভাবে ফাইল এডিট করতে দেয় না
  - ব্যাশ কমান্ড চালানোর আগে অনুমতি চায়
  - অপরিচিত কোডবেস এক্সপ্লোর করা বা পরিবর্তনের পরিকল্পনা করার জন্য আদর্শ

এছাড়াও জটিল অনুসন্ধান এবং মাল্টিস্টেপ টাস্কের জন্য একটি **general** সাবএজেন্ট অন্তর্ভুক্ত রয়েছে।
এটি অভ্যন্তরীণভাবে ব্যবহৃত হয় এবং মেসেজে `@general` লিখে ব্যবহার করা যেতে পারে।

এজেন্টদের সম্পর্কে আরও জানুন: [docs](https://craftcode-website.onrender.com/docs/agents)।

### ডকুমেন্টেশন (Documentation)

কিভাবে CraftCode কনফিগার করবেন সে সম্পর্কে আরও তথ্যের জন্য, [**আমাদের ডকস দেখুন**](https://craftcode-website.onrender.com/docs)।

### অবদান (Contributing)

আপনি যদি CraftCode এ অবদান রাখতে চান, অনুগ্রহ করে একটি পুল রিকোয়েস্ট সাবমিট করার আগে আমাদের [কন্ট্রিবিউটিং ডকস](./CONTRIBUTING.md) পড়ে নিন।

### CraftCode এর উপর বিল্ডিং (Building on CraftCode)

আপনি যদি এমন প্রজেক্টে কাজ করেন যা CraftCode এর সাথে সম্পর্কিত এবং প্রজেক্টের নামের অংশ হিসেবে "CraftCode" ব্যবহার করেন, উদাহরণস্বরূপ "CraftCode-dashboard" বা "CraftCode-mobile", তবে দয়া করে আপনার README তে একটি নোট যোগ করে স্পষ্ট করুন যে এই প্রজেক্টটি CraftCode দল দ্বারা তৈরি হয়নি এবং আমাদের সাথে এর কোনো সরাসরি সম্পর্ক নেই।

---

**আমাদের কমিউনিটিতে যুক্ত হোন** [Discord](https://https://craftcode-website.onrender.com) | [X.com](https://craftcode-website.onrender.com)
