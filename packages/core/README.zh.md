# @phyllo/core

Phyllo 站点的构建、预览与类型生成，[Phyllo CLI](https://phyllo.js.org/zh/reference/cli) 也基于这个包。

[English](./README.md) | 中文

## 安装

需要 Bun 1.5 或更高版本。初始化工具已在站点中声明核心包和运行时依赖。手动创建站点时，在站点目录运行以下命令。

```sh
bun add phyllo react react-dom phyllo-theme-docs
bun add --dev @phyllo/core
```

## 使用

新建 `content/index.mdx`，写入首页正文。在 `phyllo.config.ts` 中指定已安装的文档主题。

```ts
import type { Config } from '@phyllo/core';

export default {
  theme: 'phyllo-theme-docs',
  title: 'My site',
  lang: 'en',
} satisfies Config;
```

在站点根目录用 Bun 运行以下脚本。

```ts
import { build } from '@phyllo/core';

const result = await build('.');

console.log(`Built ${result.pages} pages → ${result.outdir}`);
```

## API

- `build(directory?)` 构建站点，返回 `outdir`、`pages` 和 `files`。
- `dev(directory?, options?)` 启动预览服务，选项有 `port` 和 `hostname`，返回 `url`、`exited` 和 `stop()`。
- `sync(directory?)` 将页面地址和内容目录类型写入 `.phyllo/types.d.ts`，返回该文件的绝对路径。

三个函数默认使用当前目录。传入站点目录不会改变调用进程的工作目录。`dev` 在站点根目录启动子进程，`build` 和 `sync` 在调用进程中运行。跨目录调用时，配置文件可以用 `Bun.file(new URL('./package.json', import.meta.url))` 读取同目录下的文件。

包中导出了 `Config`、`BuildResult` 和 `DevOptions` 类型。全部配置项见 [站点配置参考](https://phyllo.js.org/zh/reference/configuration)。
