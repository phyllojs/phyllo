import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

import { assertOutputPaths, outputPath } from '../src/build/output';

test('产物路径范围', () => {
  const outdir = resolve('dist');

  expect(outputPath(outdir, 'zh/index.html')).toBe(
    resolve(outdir, 'zh/index.html'),
  );

  expect(() => outputPath(outdir, '../external/article.html')).toThrow(
    'Output file escapes the output directory: ../external/article.html',
  );
});

test('文件与目录冲突', () => {
  const paths = new Set(['guide.html/api/index.html', 'guide.html']);

  expect(() => assertOutputPaths(paths)).toThrow(
    'Output paths conflict: guide.html and guide.html/api/index.html',
  );
});
