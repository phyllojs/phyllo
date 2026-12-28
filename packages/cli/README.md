# @phyllo/cli

The `phyllo` command for creating, previewing, and building Phyllo sites.

English | [中文](./README.zh.md)

## Install

Requires Bun 1.5 or later.

```sh
bun add --global @phyllo/cli
```

## Usage

```sh
phyllo init my-site --theme phyllo-theme-docs
cd my-site
bun install
phyllo dev
```

| Command                    | Description                      |
| -------------------------- | -------------------------------- |
| `phyllo init [directory]`  | Create a site                    |
| `phyllo dev [directory]`   | Start the preview server         |
| `phyllo build [directory]` | Generate the static site         |
| `phyllo sync [directory]`  | Generate content directory types |
| `phyllo theme <directory>` | Create a theme package           |

`dev`, `build`, and `sync` default to the current directory and use the site’s copy of `@phyllo/core`. Updating the global CLI leaves that version unchanged.

Run `phyllo <command> --help` for options or see the [CLI reference](https://phyllo.js.org/en/reference/cli).
