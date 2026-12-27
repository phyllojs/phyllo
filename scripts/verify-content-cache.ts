import {
  deepEqual,
  notStrictEqual,
  ok,
  rejects,
  strictEqual,
} from 'node:assert/strict';
import { mkdtempDisposable, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { write } from 'bun';

import { createBuild, type SiteBuild } from '../packages/core/src/build';
import {
  type ContentCache,
  createCompiler,
} from '../packages/core/src/content/compile';
import { contentPaths } from '../packages/core/src/content/paths';
import { dev } from '../packages/core/src/dev';
import { verifyProject } from './verify-project';

/** 等待开发服务返回指定状态和正文，超时信号也能中止挂起的请求。 */
async function waitFor(
  base: URL,
  pathname: string,
  status: number,
  marker = '',
) {
  const signal = AbortSignal.timeout(20_000);

  let last: string;

  for (;;) {
    try {
      const response = await fetch(new URL(pathname, base), { signal });
      const body = await response.text();
      const found = body.includes(marker);

      if (response.status === status && found) {
        return body;
      }
      last = `${response.status}${!found ? `（缺少 ${marker}）` : ''}`;
    } catch (error) {
      last = String(error);
    }

    if (signal.aborted) {
      throw new Error(`${pathname} 未在时限内变为 ${status}：${last}`);
    }
    await Bun.sleep(200);
  }
}

/**
 * 验证内容缓存的复用与释放，以及资源、目录链接和配置依赖变化后的重建。
 */
await using temp = await mkdtempDisposable(
  join(tmpdir(), 'phyllo-content-cache-'),
);
const root = await realpath(temp.path);
const content = join(root, 'content');
const distSource = join(root, 'dist/source');

const outdirError = /must not be inside the output directory/;

// 同一次生产构建复用结果，开发模式和下次构建读取新资源。
const page = join(content, 'page.mdx');
const image = join(content, 'pic.svg');

await write(page, ['![示例][pic]', '', '[pic]: ./pic.svg'].join('\n'));
await write(image, '<svg><!--a--></svg>');

const project = verifyProject(root);
const { byFile } = contentPaths(['page.mdx', 'linked.mdx']);
const production = createCompiler(project, byFile);
const built = await production(page);
const cache: ContentCache = new Map();
const compile = (path: string) =>
  createCompiler(project, byFile, { cache, files: new Set() }, cache)(path);
const first = await compile(page);
const firstPath = first.assets.get(image)?.target;

ok(firstPath, '未收集页面引用的资源。');
strictEqual(await compile(page), first, '源码和资源未变时应复用编译结果。');

await write(image, '<svg><!--b--></svg>');

strictEqual(
  await production(page),
  built,
  '同一次生产构建应复用首次编译结果。',
);

const updated = await compile(page);
const updatedPath = updated.assets.get(image)?.target;

ok(updatedPath && updatedPath !== firstPath, '开发时修改资源应更新资源地址。');

const next = await createCompiler(project, byFile)(page);

strictEqual(
  next.assets.get(image)?.target,
  updatedPath,
  '下一次生产构建应使用更新后的资源。',
);

// 链接目标切换：复用与全新编译产出相同的新资源。
const mediaOld = join(root, 'media-old');
const mediaNew = join(root, 'media-new');
const mediaLink = join(content, 'media');
const linkedPage = join(content, 'linked.mdx');

await write(join(mediaOld, 'pic.svg'), '<svg><!--old--></svg>');
await write(join(mediaNew, 'pic.svg'), '<svg><!--new--></svg>');
await symlink(mediaOld, mediaLink);
await write(linkedPage, '![pic](./media/pic.svg)\n');

const linked = await compile(linkedPage);
const linkedImage = join(mediaLink, 'pic.svg');
const linkedPath = linked.assets.get(linkedImage)?.target;

await rm(mediaLink, { force: true });
await symlink(mediaNew, mediaLink);

const reused = await compile(linkedPage);
const reusedPath = reused.assets.get(linkedImage)?.target;
const fresh = await createCompiler(project, byFile)(linkedPage);

ok(
  linkedPath && reusedPath && reusedPath !== linkedPath,
  '切换链接目标应更新资源地址。',
);

strictEqual(
  fresh.assets.get(linkedImage)?.target,
  reusedPath,
  '复用与全新编译应使用相同的资源。',
);

// 链接改指向输出目录：复用与全新编译都报错。
await write(join(distSource, 'pic.svg'), '<svg><!--old--></svg>');
await rm(mediaLink, { force: true });
await symlink(distSource, mediaLink);

await rejects(compile(linkedPage), outdirError, '复用编译');

await rejects(
  createCompiler(project, byFile)(linkedPage),
  outdirError,
  '全新编译',
);

// 新旧目标内容相同但新目标位于输出目录：仍执行校验。
await write(join(distSource, 'pic.svg'), '<svg><!--new--></svg>');
await rejects(compile(linkedPage), outdirError, '相同内容的输出目录目标');

// 配置值变化：复用与全新构建使用同一份新配置。
const site = join(root, 'config-site');
const options = join(site, 'options.json');
const resources = { styles: [], scripts: [], head: [] };

await write(
  join(site, 'content/index.mdx'),
  ['```js', 'const highlighted = 1;', '```', ''].join('\n'),
);

const old = join(site, 'content/old.md');
const draft = join(site, 'content/draft.md');
const preview = join(site, 'content/preview.svg');

await write(draft, '![Preview](./preview.svg)');
await write(preview, '<svg />');

await write(old, ['# Guide', '', '## Install', '', 'Install Bun.'].join('\n'));

await write(
  options,
  JSON.stringify({ title: 'TITLE_ONE', highlight: false, search: false }),
);

const redirects = join(site, 'redirects.ts');

await write(redirects, 'export default {};');

await write(
  join(site, 'phyllo.config.ts'),
  [
    "import options from './options.json';",
    "import redirects from './redirects';",
    '',
    'export default {',
    '  redirects,',
    "  theme: 'phyllo-theme-docs',",
    '  title: options.title,',
    '  search: options.search,',
    '  markdown: { highlight: options.highlight },',
    '};',
    '',
  ].join('\n'),
);

await symlink(
  join(import.meta.dir, '../docs/node_modules'),
  join(site, 'node_modules'),
);

const cachedBlobs = () =>
  Object.keys(require.cache).filter(url => url.startsWith('blob:'));
const before = cachedBlobs();
const initialBuild = await createBuild(site, { development: true });
const initialHtml = await initialBuild.render('/', resources);

if (
  !initialHtml.includes('TITLE_ONE') ||
  initialHtml.includes('class="shiki')
) {
  throw new Error('初始构建未按配置值渲染标题与高亮。');
}

const searchPath = ({ files }: SiteBuild) =>
  files.keys().find(path => path.startsWith('_phyllo/search-'));

strictEqual(searchPath(initialBuild), undefined, '关闭搜索时不应生成索引。');

await write(
  options,
  JSON.stringify({ title: 'TITLE_TWO', highlight: true, search: true }),
);

const reusedBuild = await createBuild(site, {
  development: true,
  previous: initialBuild,
});
const entry = Bun.file(join(site, '.phyllo/dev/app.ts'));
const original = await entry.text();
const freshBuild = await createBuild(site, { development: true });
const productionBuild = await createBuild(site);
const originalSearch = searchPath(productionBuild);

ok(
  originalSearch && original.includes(`/${originalSearch}`),
  '开发入口应引用与生产构建相同的索引。',
);

strictEqual(await entry.text(), original, '相同内容应复用开发入口。');

const searchUrls = async (build: SiteBuild) => {
  const path = searchPath(build);
  const index = path && build.files.get(path);

  ok(index instanceof Blob, '未生成搜索索引。');

  return (await index.json()).map(({ url }: { url: string }) => url);
};

for (const [name, build] of [
  ['复用构建', reusedBuild],
  ['全新构建', freshBuild],
] as const) {
  const html = await build.render('/', resources);

  if (!html.includes('TITLE_TWO') || !html.includes('class="shiki')) {
    throw new Error(`${name}未使用新的配置值。`);
  }

  deepEqual(
    await searchUrls(build),
    ['/draft', '/', '/old', '/old#install'],
    `${name}的搜索索引不完整。`,
  );
}

// 编译失败的正文不保留旧索引，生产构建仍然报错。
await write(old, '[Install](./install.md)');

const broken = await createBuild(site, {
  development: true,
  previous: reusedBuild,
});

await rejects(broken.render('/old', resources), /Cannot find page/);
deepEqual(await searchUrls(broken), ['/draft', '/']);
await rejects(createBuild(site), /Cannot find page/);

// 只改正文，页面信息不变，开发入口仍需通知浏览器刷新搜索索引。
await write(
  old,
  ['# Guide', '', '## Install', '', 'Install Bun 1.5.'].join('\n'),
);

const updatedBuild = await createBuild(site, {
  development: true,
  previous: reusedBuild,
});
const updatedSearch = searchPath(updatedBuild);

ok(
  updatedSearch && (await entry.text()).includes(`/${updatedSearch}`),
  '开发入口应引用更新后的索引。',
);
notStrictEqual(updatedSearch, originalSearch, '正文变化应更新搜索索引地址。');

// 移除草稿，修改重定向，未改动的正文仍可复用。
ok(updatedBuild.devInputs?.content.has(old), '普通页面应加载正文。');
ok(updatedBuild.devInputs?.files.has(preview), '应监听正文引用的图片。');
await rm(draft);
await write(redirects, "export default { '/old': '/' };");

const cachedBuild = await createBuild(site, {
  development: true,
  previous: updatedBuild,
});

if (cachedBuild.redirects.get('/old') !== '/') {
  throw new Error('重建未加载新的重定向配置。');
}

strictEqual(
  cachedBuild.devInputs?.cache.has(draft),
  false,
  '应释放已删除的草稿。',
);

strictEqual(
  cachedBuild.devInputs?.files.has(preview),
  false,
  '应停止监听草稿图片。',
);

const cached = cachedBuild.devInputs?.cache.get(old);

ok(cached, '重定向页面应保留元数据。');

strictEqual(
  cached,
  updatedBuild.devInputs?.cache.get(old),
  '重定向变化不应导致正文重新编译。',
);

strictEqual(
  cachedBuild.devInputs?.content.has(old),
  false,
  '重定向页面不应加载正文。',
);

deepEqual(
  await searchUrls(cachedBuild),
  ['/'],
  '搜索索引应排除重定向页面及其章节。',
);
deepEqual(cachedBlobs(), before, '重建后不应残留临时模块。');

// 真实开发服务使用配置导入的 JSON。
const server = await dev(site, { port: 0 });

try {
  const response = await fetch(new URL('/old?tab=mac', server.url));
  const page = await response.text();

  strictEqual(
    response.url,
    new URL('/?tab=mac', server.url).href,
    '重定向应保留查询参数。',
  );

  if (!page.includes('TITLE_TWO') || !page.includes('class="shiki')) {
    throw new Error('开发服务初始页面未使用配置值。');
  }

  await write(
    options,
    JSON.stringify({ title: 'TITLE_THREE', highlight: false, search: true }),
  );

  const updated = await waitFor(server.url, '/', 200, 'TITLE_THREE');

  if (updated.includes('class="shiki')) {
    throw new Error('开发重建未使用新的高亮配置。');
  }

  // 插件运行时才导入的站外模块也应触发重建。
  const footer = join(root, 'footer.ts');

  await write(footer, "export default 'Draft';");

  await write(
    join(site, 'phyllo.config.ts'),
    [
      'const footer = () => async tree => {',
      "  const { default: value } = await import('../footer.ts');",
      "  tree.children.push({ type: 'paragraph', children: [{ type: 'text', value }] });",
      '};',
      '',
      "export default { theme: 'phyllo-theme-docs', markdown: { remarkPlugins: [footer] } };",
    ].join('\n'),
  );
  await waitFor(server.url, '/', 200, '<p>Draft</p>');
  await write(footer, "export default 'Published';");
  await waitFor(server.url, '/', 200, '<p>Published</p>');
} finally {
  await server.stop();
}

console.log('内容缓存与配置依赖验证通过。');
