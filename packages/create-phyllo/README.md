# create-phyllo

Create a Phyllo site with Bun.

English | [中文](./README.zh.md)

## Usage

Use Bun 1.5 or later. The target directory must be new, empty, or contain only `.git`.

```sh
bun create phyllo my-site
cd my-site
bun install
bun run dev
```

Omit `my-site` to be prompted for a project name. Choose **Documentation** for the docs theme or **Custom theme** to create a local theme. To skip the prompt, pass a package name with `--theme` or `-t`.

See the [CLI reference](https://phyllo.js.org/en/reference/cli) for `phyllo init` and `phyllo theme`.
