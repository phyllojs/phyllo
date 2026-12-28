# Phyllo

Phyllo is a static site framework for Markdown and MDX. Build themes with React and use Bun to preview and build your site.

English | [中文](./README.zh.md) | [Documentation](https://phyllo.js.org/en/guide/introduction)

## Quick start

Install [Bun 1.5 or later](https://bun.com/docs/installation).

```sh
bun create phyllo my-site
cd my-site
bun install
bun run dev
```

Choose **Documentation** to use the docs theme or **Custom theme** to create a local theme in `themes/`.

Write articles in `content/` and configure your site in `phyllo.config.ts`. Run `bun run build`, then [deploy the contents of `dist/`](https://phyllo.js.org/en/guide/deployment) to a static host.

## Packages

| Package                                     | Description                                                |
| ------------------------------------------- | ---------------------------------------------------------- |
| [`phyllo`](./packages/phyllo)               | React Hooks and shared types for themes and MDX components |
| [`@phyllo/core`](./packages/core)           | Build, preview, and type generation for sites              |
| [`@phyllo/cli`](./packages/cli)             | The `phyllo` command line tool                             |
| [`create-phyllo`](./packages/create-phyllo) | Site and theme scaffolding                                 |
| [`phyllo-theme-docs`](./themes/docs)        | The official documentation theme                           |
