# create-phyllo

用 Bun 创建 Phyllo 站点。

[English](./README.md) | 中文

## 使用

需要 Bun 1.5 或更高版本。可以新建目录，也可以使用空目录或仅包含 `.git` 的目录。

```sh
bun create phyllo my-site
cd my-site
bun install
bun run dev
```

省略 `my-site` 时，工具会询问项目名称。选择 **Documentation** 使用文档主题，或选择 **Custom theme** 创建本地主题。也可以用 `--theme` 或 `-t` 直接指定主题包名。

`phyllo init` 和 `phyllo theme` 的说明见 [命令行工具](https://phyllo.js.org/zh/reference/cli)。
