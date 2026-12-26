import { app } from './app';
import { startClient } from 'phyllo/render';

if (!import.meta.hot || !document.querySelector('[data-phyllo-error]')) {
  await startClient(app);
}

import.meta.hot.accept();
