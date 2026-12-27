import { usePage, usePages, useSite } from 'phyllo';
import { type ReactNode, useId } from 'react';

import { resolveDocs } from '../hooks/docs-data';
import { DocsContext } from '../hooks/use-docs';

import { Head } from './head';
import { Header } from './header';
import { Main } from './main';
import { Outline } from './outline';
import { Sidebar } from './sidebar';

import './style.css';

/**
 * 主题布局属性。
 */
export interface LayoutProps {
  children?: ReactNode;
}

/**
 * 文档主题布局：输出 HTML 文档、头部元信息、导航、搜索与正文。
 */
export default function Layout({ children }: LayoutProps) {
  const docs = resolveDocs({
    site: useSite(),
    page: usePage(),
    pages: usePages(),
  });
  const { page, frontmatter, layout, lang, sections, text } = docs;
  const mainId = useId();
  const hasSidebar = layout === 'doc' && sections.length > 0;

  if (page.url === '/' && frontmatter.locales !== undefined) {
    return null;
  }

  // 浏览器在接管前恢复保存的明暗设置，仅允许 html 自身存在预期的属性差异。
  return (
    <DocsContext value={docs}>
      <html lang={lang} suppressHydrationWarning>
        <Head />
        <body>
          {layout === false ? (
            children
          ) : (
            <>
              <a className="skip-link" href={`#${mainId}`}>
                {text.skip}
              </a>
              <Header />
              <div
                className={`docs-shell is-${layout}${hasSidebar ? ' has-sidebar' : ''}`}
              >
                {hasSidebar && <Sidebar />}
                <Main id={mainId}>{children}</Main>
                {layout !== 'home' && <Outline content={children} />}
              </div>
            </>
          )}
        </body>
      </html>
    </DocsContext>
  );
}
