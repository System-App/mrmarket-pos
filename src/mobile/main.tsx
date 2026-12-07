import './mobile.css';
import { render } from 'preact';
import { registerSW } from 'virtual:pwa-register';
import { installStylePx } from '../app/stylePx';
import { App } from './App';

installStylePx();

// The phone has nothing to lose on update: take new versions straight away.
if ('serviceWorker' in navigator) {
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      void update(true);
    },
  });
}

document.getElementById('boot')?.remove();
render(<App />, document.getElementById('app')!);
