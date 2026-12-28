import { useState } from 'react';

export default function CopyCommand({
  command,
  label = '复制命令',
  copiedLabel = '已复制',
}: {
  command: string;
  label?: string;
  copiedLabel?: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button type="button" onClick={copy}>
      {copied ? copiedLabel : label}
    </button>
  );
}
