# phyllo

为 Phyllo 主题和 MDX 组件提供 React Hooks 与共享类型。

[English](./README.md) | 中文

## 安装

需要 Bun 1.5 或更高版本。

```sh
bun add phyllo react react-dom
```

## 使用

在 Phyllo 渲染的组件中调用 Hook。

```tsx
import { usePage } from 'phyllo';

export function PageTitle() {
  const page = usePage();

  return <h1>{page.title}</h1>;
}
```

| Hook               | 返回内容                                           |
| ------------------ | -------------------------------------------------- |
| `useSite()`        | 站点信息                                           |
| `usePage()`        | 当前页面                                           |
| `useFrontmatter()` | 当前页面的 frontmatter                             |
| `usePages()`       | 文章元数据，不含正文                               |
| `useSearch()`      | 本地查询函数，调用后返回 `Promise<SearchResult[]>` |

在主题的 `<head>` 中渲染 `HeadResources`，引入样式和脚本，写入页面资源信息和 `head` 中配置的标签。

## TypeScript

`phyllo/client` 提供 Markdown、MDX、CSS 和图片的导入类型。站点和主题模板已在 `tsconfig.json` 中启用它。

```json
{
  "compilerOptions": {
    "types": ["bun", "phyllo/client"]
  }
}
```

详细说明见 [Hooks 参考](https://phyllo.js.org/zh/reference/hooks)。
