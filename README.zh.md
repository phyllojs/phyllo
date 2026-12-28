# Phyllo

Phyllo 是一个静态站点框架。用 Markdown 或 MDX 写文章，用 React 定制主题，用 Bun 预览和构建站点。

[English](./README.md) | 中文 | [文档](https://phyllo.js.org/zh/guide/introduction)

## 快速上手

需要 [Bun 1.5 或更高版本](https://bun.com/docs/installation)。

```sh
bun create phyllo my-site
cd my-site
bun install
bun run dev
```

选择 **Documentation** 使用文档主题，或选择 **Custom theme** 在 `themes/` 下创建本地主题。

在 `content/` 中写文章，在 `phyllo.config.ts` 中配置站点。运行 `bun run build` 后，将 `dist/` 目录的内容 [部署到静态托管服务](https://phyllo.js.org/zh/guide/deployment)。

## 包

| 包                                          | 说明                                         |
| ------------------------------------------- | -------------------------------------------- |
| [`phyllo`](./packages/phyllo)               | 主题和 MDX 组件使用的 React Hooks 与共享类型 |
| [`@phyllo/core`](./packages/core)           | 站点的构建、预览与类型生成                   |
| [`@phyllo/cli`](./packages/cli)             | `phyllo` 命令行工具                          |
| [`create-phyllo`](./packages/create-phyllo) | 站点与主题脚手架                             |
| [`phyllo-theme-docs`](./themes/docs)        | 官方文档主题                                 |
