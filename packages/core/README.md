# @phyllo/core

Build, preview, and type generation for Phyllo sites. The [Phyllo CLI](https://phyllo.js.org/en/reference/cli) uses this package.

English | [中文](./README.zh.md)

## Install

Requires Bun 1.5 or later. Generated sites already list their dependencies. To set up a site manually, run the following commands in the site directory.

```sh
bun add phyllo react react-dom phyllo-theme-docs
bun add --dev @phyllo/core
```

## Usage

Create `content/index.mdx` with your homepage content. In `phyllo.config.ts`, select the documentation theme.

```ts
import type { Config } from '@phyllo/core';

export default {
  theme: 'phyllo-theme-docs',
  title: 'My site',
  lang: 'en',
} satisfies Config;
```

Run this script with Bun from the site directory.

```ts
import { build } from '@phyllo/core';

const result = await build('.');

console.log(`Built ${result.pages} pages → ${result.outdir}`);
```

## API

- `build(directory?)` builds the site and returns `outdir`, `pages`, and `files`.
- `dev(directory?, options?)` starts the preview server. Options are `port` and `hostname`. Returns `url`, `exited`, and `stop()`.
- `sync(directory?)` writes `.phyllo/types.d.ts` and returns its absolute path.

The site directory defaults to the current directory. Passing a path leaves the caller’s working directory unchanged. `dev` starts a child process in the site directory. `build` and `sync` run in the calling process. To read a file next to the config from any working directory, use `Bun.file(new URL('./package.json', import.meta.url))`.

The package exports the `Config`, `BuildResult`, and `DevOptions` types. See the [configuration reference](https://phyllo.js.org/en/reference/configuration) for all options.
