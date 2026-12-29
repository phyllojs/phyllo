import { join, relative, sep } from 'node:path';

import { file } from 'bun';
import type { AppContext } from 'phyllo/render';

import type { Project } from '../config/project';
import type { ContentIndex } from '../content';
import { writeIfChanged } from '../utils/fs';

/** 入口模板目录。 */
const TEMPLATE_DIR = new URL('./templates/', import.meta.url);

/**
 * 读取入口模板。
 *
 * @param name - 入口名称。
 * @returns 模板内容。
 */
export function readTemplate(
  name: 'app' | 'client' | 'server' | 'reload',
): Promise<string> {
  return file(new URL(`${name}.ts.tpl`, TEMPLATE_DIR)).text();
}

/**
 * 用值替换模板中的 `__NAME__` 占位符。
 *
 * @param source - 模板内容。
 * @param values - 占位符名称到代码片段的映射。
 * @returns 替换后的源码。
 * @throws 模板出现未提供值的占位符时抛出错误。
 */
export function fillTemplate(
  source: string,
  values: Record<string, string>,
): string {
  return source.replace(/__([A-Z_]+)__/g, (_match, name: string) => {
    const value = values[name];

    if (value === undefined) {
      throw new Error(`Unknown template placeholder: ${name}`);
    }
    return value;
  });
}

/** 写入共享的应用模块，返回客户端与服务端的入口路径。 */
export async function writeEntries(
  { config, content }: Project,
  { pages, entries, searchUrl }: ContentIndex,
  entryDir: string,
) {
  const { base, title, description, lang, theme, redirects } = config;
  const context: AppContext = {
    site: { base, title, description, lang, search: !!searchUrl },
    pages,
    home:
      !Object.hasOwn(redirects, '/') && !pages.some(page => page.url === '/')
        ? { url: '/', title: '', frontmatter: {}, hasContent: false }
        : undefined,
    searchUrl,
  };
  const quote = JSON.stringify;
  const runtimePath = join(import.meta.dir, '..', 'runtime.tsx');
  // 只匹配索引收录的文件。删除文章时，Bun 可以在入口重写前移除失效的匹配。
  const patterns = entries.map(
    filePath => `./${filePath.replace(/[!{}*?[\]\\]/g, '\\$&')}`,
  );
  const [appTemplate, clientTemplate, serverTemplate] = await Promise.all([
    readTemplate('app'),
    readTemplate('client'),
    readTemplate('server'),
  ]);

  const app = fillTemplate(appTemplate, {
    THEME: quote(theme),
    CONTEXT: quote(JSON.stringify(context)),
    CONTENT: quote(relative(entryDir, content).split(sep).join('/')),
    PATHS: quote(patterns),
  });
  const client = join(entryDir, 'client.ts');
  const server = join(entryDir, 'server.ts');

  await Promise.all([
    writeIfChanged(join(entryDir, 'app.ts'), app),
    writeIfChanged(client, clientTemplate),
    writeIfChanged(
      server,
      fillTemplate(serverTemplate, { RUNTIME: quote(runtimePath) }),
    ),
  ]);

  return { client, server };
}
