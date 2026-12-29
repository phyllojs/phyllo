import { equal, ok } from 'node:assert/strict';
import { join } from 'node:path';

import { resolveConfig } from '../packages/core/src/config';
import type { Project } from '../packages/core/src/config/project';

/** 验证编译器使用的最小工程。 */
export function verifyProject(root: string): Project {
  return {
    root,
    content: join(root, 'content'),
    outdir: join(root, 'dist'),
    workDir: join(root, '.phyllo'),
    config: resolveConfig({
      theme: 'phyllo-theme-verify',
      markdown: { highlight: false },
    }),
  };
}

export function expectIncludes(
  name: string,
  text: string,
  values: readonly string[],
) {
  for (const value of values) {
    ok(text.includes(value), `${name}缺少：${value}`);
  }
}

async function read(
  url: URL,
  signal: AbortSignal,
  status: number,
  marker: string,
) {
  const response = await fetch(url, { signal });
  const body = await response.text();

  equal(response.status, status, `${url.pathname} 状态码不符。`);
  ok(body.includes(marker), `${url.pathname} 返回 ${status}，缺少：${marker}`);

  return body;
}

async function poll<T>(
  pathname: string,
  check: (signal: AbortSignal) => Promise<T>,
) {
  const signal = AbortSignal.timeout(20_000);

  let last: unknown;

  while (!signal.aborted) {
    try {
      return await check(signal);
    } catch (error) {
      if (signal.aborted) {
        break;
      }
      last = error;
    }
    await Bun.sleep(200);
  }

  throw new Error(`${pathname} 验证超时`, { cause: last ?? signal.reason });
}

export function waitFor(
  base: URL,
  pathname: string,
  status: number,
  marker = '',
) {
  const url = new URL(pathname, base);

  return poll(pathname, signal => read(url, signal, status, marker));
}

/** 热更新会替换客户端入口，每轮都从当前页面读取脚本地址。 */
export function waitForPage(base: URL, pathname: string, marker: string) {
  const url = new URL(pathname, base);

  return poll(pathname, async signal => {
    const page = await read(url, signal, 200, marker);
    const [, entry] = /src="(\/_bun\/client\/[^"]+)"/.exec(page) ?? [];

    ok(entry, '开发页面缺少客户端入口。');
    const bundle = await read(new URL(entry, base), signal, 200, marker);

    return { page, bundle };
  });
}
