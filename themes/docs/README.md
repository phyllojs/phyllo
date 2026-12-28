# phyllo-theme-docs

The official documentation theme for Phyllo, with chapter navigation, a sidebar, search, a page outline, and a customizable home page.

English | [中文](./README.zh.md)

## Usage

```sh
bun create phyllo my-site --theme phyllo-theme-docs
cd my-site
bun install
bun run dev
```

For an existing site, follow the [installation instructions](https://phyllo.js.org/en/themes/installation#npm-themes).

## Configuration

Configure [navigation](https://phyllo.js.org/en/themes/docs/navigation) and the [homepage](https://phyllo.js.org/en/themes/docs/homepage) in the frontmatter of `content/index.mdx`. For a [multilingual site](https://phyllo.js.org/en/themes/docs/languages), you can customize both on each language’s homepage.

To enable local search, set `search: true` in `phyllo.config.ts`. For Algolia, see [Set up Algolia search](https://phyllo.js.org/en/themes/docs/search#algolia).

See the [theme configuration reference](https://phyllo.js.org/en/themes/docs/configuration) for all options.
