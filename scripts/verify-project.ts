import { ok } from 'node:assert/strict';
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

export function clientEntry(page: string) {
  const [, entry] = /src="(\/_bun\/client\/[^"]+)"/.exec(page) ?? [];

  ok(entry, '开发页面缺少客户端入口。');

  return entry;
}

/** 等待开发服务返回指定状态和正文，超时信号也能中止挂起的请求。 */
export async function waitFor(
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
