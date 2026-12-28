# phyllo-theme-docs

Phyllo 官方文档主题，提供章节导航、侧栏、搜索、页内目录和可自定义的首页。

[English](./README.md) | 中文

## 使用

```sh
bun create phyllo my-site --theme phyllo-theme-docs
cd my-site
bun install
bun run dev
```

已有站点请参考 [安装文档主题](https://phyllo.js.org/zh/themes/installation#npm-themes)。

## 配置

在 `content/index.mdx` 的 frontmatter 中设置 [导航](https://phyllo.js.org/zh/themes/docs/navigation) 和 [首页](https://phyllo.js.org/zh/themes/docs/homepage)。[多语言站点](https://phyllo.js.org/zh/themes/docs/languages) 可以在各语言的首页分别设置这两项。

要启用本地搜索，请在 `phyllo.config.ts` 中设置 `search: true`。要接入 Algolia，请参考 [配置搜索](https://phyllo.js.org/zh/themes/docs/search#algolia)。

完整选项见 [文档主题配置](https://phyllo.js.org/zh/themes/docs/configuration)。
