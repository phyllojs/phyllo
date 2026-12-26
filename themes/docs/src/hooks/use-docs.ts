import { createContext, useContext } from 'react';

import type { resolveDocs } from './docs-data';

export const DocsContext = createContext<ReturnType<typeof resolveDocs> | null>(
  null,
);

/**
 * 读取文档布局为当前页面解析的主题数据。
 */
export function useDocs() {
  const docs = useContext(DocsContext);

  if (!docs) {
    throw new Error('Docs components must be rendered inside the docs layout.');
  }
  return docs;
}
