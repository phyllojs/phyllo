import { dirname } from 'node:path';

import { file, Glob, write } from 'bun';

const tag = import.meta.env.GITHUB_REF_NAME;
const output = import.meta.env.GITHUB_OUTPUT;

if (!tag) {
  throw new Error(`Invalid release tag: ${tag}`);
}

if (!output) {
  throw new Error('GITHUB_OUTPUT is not defined');
}

for await (const path of new Glob('{packages,themes}/*/package.json').scan()) {
  const { name, version } = await file(path).json();

  if (tag === `${name}@${version}`) {
    await write(output, `directory=${dirname(path)}\n`);
    process.exit(0);
  }
}

throw new Error(
  `Git tag "${tag}" does not match any workspace package version`,
);
