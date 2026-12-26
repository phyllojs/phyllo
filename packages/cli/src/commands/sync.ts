import { executeCommand } from 'create-phyllo';
import { Command } from 'rebake';

import { enterSite } from '../core';

/**
 * phyllo sync 命令。
 */
@Command({
  name: 'sync',
  args: '[directory]',
  description: 'Generate content directory types',
})
export class SyncCommand {
  /**
   * @param directory - 站点根目录，默认为当前目录。
   * @param extraArguments - Rebake 传入的多余参数。
   */
  public constructor(directory?: string, ...extraArguments: string[]) {
    executeCommand(async () => {
      const { sync } = await enterSite(directory);
      const path = await sync();

      console.log(`Generated ${path}`);
    }, extraArguments);
  }
}
