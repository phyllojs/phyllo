# phyllo

React Hooks and shared types for Phyllo themes and MDX components.

English | [中文](./README.zh.md)

## Install

Requires Bun 1.5 or later.

```sh
bun add phyllo react react-dom
```

## Usage

Call hooks in components rendered by Phyllo.

```tsx
import { usePage } from 'phyllo';

export function PageTitle() {
  const page = usePage();

  return <h1>{page.title}</h1>;
}
```

| Hook               | Returns                                                              |
| ------------------ | -------------------------------------------------------------------- |
| `useSite()`        | Site metadata                                                        |
| `usePage()`        | Current page                                                         |
| `useFrontmatter()` | Current page frontmatter                                             |
| `usePages()`       | Article metadata, without loading article bodies                     |
| `useSearch()`      | The local search query function, returning `Promise<SearchResult[]>` |

In a theme, render `HeadResources` inside `<head>` to include styles, scripts, page resources, and the tags configured in `head`.

## TypeScript

`phyllo/client` declares types for Markdown, MDX, CSS, and image imports. The site and theme templates already include it in `tsconfig.json`.

```json
{
  "compilerOptions": {
    "types": ["bun", "phyllo/client"]
  }
}
```

See the [Hooks reference](https://phyllo.js.org/en/reference/hooks) for details.
