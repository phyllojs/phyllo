import * as React from 'react';

import 'mdx';
import './modules';

/** React 19 使用 React.JSX，MDX 的组件类型需要显式指定 JSX 命名空间。 */
declare module 'mdx/types.js' {
  export import JSX = React.JSX;
}
