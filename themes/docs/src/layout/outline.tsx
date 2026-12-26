import type { ReactNode } from 'react';

import { useOutline } from '../hooks/use-outline';

/**
 * 本页内容导航，高亮当前浏览的标题。
 */
export function Outline({ content }: { content: ReactNode }) {
  const outline = useOutline(content);

  if (!outline) {
    return null;
  }
  const { title, headings, activeHeading } = outline;

  return (
    <nav className="docs-outline" aria-label={title}>
      <h2>{title}</h2>
      <ul>
        {headings.map(heading => (
          <li
            key={heading.id}
            className={heading.level === 3 ? 'outline-subitem' : undefined}
          >
            <a
              href={`#${encodeURIComponent(heading.id)}`}
              aria-current={
                activeHeading === heading.id ? 'location' : undefined
              }
            >
              <span>{heading.title}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
