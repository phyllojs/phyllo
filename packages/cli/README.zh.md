# @phyllo/cli

提供 `phyllo` 命令，用于创建、预览和构建 Phyllo 站点。

[English](./README.md) | 中文

## 安装

需要 Bun 1.5 或更高版本。

```sh
bun add --global @phyllo/cli
```

## 使用

```sh
phyllo init my-site --theme phyllo-theme-docs
cd my-site
bun install
phyllo dev
```

| 命令                       | 说明             |
| -------------------------- | ---------------- |
| `phyllo init [directory]`  | 创建站点         |
| `phyllo dev [directory]`   | 启动预览服务     |
| `phyllo build [directory]` | 生成静态站点     |
| `phyllo sync [directory]`  | 生成内容目录类型 |
| `phyllo theme <directory>` | 创建主题包       |

`dev`、`build` 和 `sync` 默认在当前目录运行，使用站点安装的 `@phyllo/core`。更新全局命令行工具不会升级站点的核心包。

运行 `phyllo <command> --help` 查看命令选项，或查阅 [命令行工具](https://phyllo.js.org/zh/reference/cli)。
