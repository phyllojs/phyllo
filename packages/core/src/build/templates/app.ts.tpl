import { type AppContext, createApp } from 'phyllo/render';
import type { ComponentType } from 'react';
import Layout from __THEME__;

const context = JSON.parse(__CONTEXT__) as AppContext;

const loaders = import.meta.glob<ComponentType>(__PATHS__, {
  base: __CONTENT__,
  exhaustive: true,
  import: 'default',
});

export const app = createApp({ Layout, ...context, loaders });
