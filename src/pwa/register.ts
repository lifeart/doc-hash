// Подключение SW к странице. Вызывается только из main.ts: веб-компонент
// <doc-hash> на чужом сайте свой SW не ставит — там кэшем управляет хозяин.
import { registerServiceWorker, shouldRegisterServiceWorker } from './sw-update';
import type { PwaState } from './state';

export function setupServiceWorker(state: PwaState) {
  const env = {
    prod: import.meta.env.PROD,
    protocol: location.protocol,
    hasServiceWorker: 'serviceWorker' in navigator,
  };
  if (!shouldRegisterServiceWorker(env)) return;

  // Пути относительно страницы: сайт живёт в /doc-hash/ (base: '').
  const url = new URL('sw.js', document.baseURI).href;
  const scope = new URL('./', document.baseURI).href;
  registerServiceWorker(navigator.serviceWorker, url, scope, {
    onNeedRefresh: () => {
      state.offlineReady = false;
      state.needRefresh = true;
    },
    onOfflineReady: () => {
      state.offlineReady = true;
    },
    reload: () => location.reload(),
    isUpdatePromptShown: () => state.needRefresh,
  })
    .then((updater) => {
      state.applyUpdate = () => updater.applyUpdate();
    })
    .catch((error: unknown) => {
      // Без SW приложение работает как раньше, просто не офлайн.
      console.warn('Service worker registration failed', error);
    });
}
