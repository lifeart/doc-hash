// Регистрация service worker и поток обновления (задача 0.6).
// Чистая логика без DOM-глобалов: контейнер и окружение передаются снаружи,
// поэтому модуль тестируется в node на подделках (src/tests/node/sw-update-test.ts).
//
// Поток: новый SW ставится в фоне и ждёт (registerType: 'prompt', skipWaiting: false).
// Пользователь видит «доступна новая версия», по кнопке ждущему SW уходит
// { type: 'SKIP_WAITING' } (сгенерированный workbox SW это понимает), затем
// по controllerchange страница перезагружается уже с новыми файлами.
//
// Новую версию может активировать другая вкладка: тогда эта страница уже под
// новым SW, а его cleanupOutdatedCaches удалил старые ленивые чанки. Если
// подсказка видна — перезагружаемся сразу; если её закрыли «Позже» — показываем
// снова, и «Обновить» (ждущего SW уже нет) просто перезагружает страницу.

export type SwEnv = {
  /** import.meta.env.PROD */
  prod: boolean;
  /** location.protocol, например 'https:' */
  protocol: string;
  /** 'serviceWorker' in navigator */
  hasServiceWorker: boolean;
};

/**
 * SW только в продакшен-сборке, открытой по http(s): в dev-сервере
 * (и в tests.html на нём) кэш мешал бы, в Electron (file://) SW не работает.
 */
export function shouldRegisterServiceWorker(env: SwEnv): boolean {
  if (!env.prod || !env.hasServiceWorker) return false;
  return env.protocol === 'https:' || env.protocol === 'http:';
}

type Listener = () => void;

export interface WorkerLike {
  state: string;
  postMessage(message: unknown): void;
  addEventListener(type: 'statechange', listener: Listener): void;
}

export interface RegistrationLike {
  installing: WorkerLike | null;
  waiting: WorkerLike | null;
  addEventListener(type: 'updatefound', listener: Listener): void;
}

export interface ContainerLike {
  controller: unknown;
  register(url: string, options: { scope: string }): Promise<RegistrationLike>;
  addEventListener(type: 'controllerchange', listener: Listener): void;
}

export type SwHandlers = {
  /** Новая версия скачана и ждёт; показать подсказку. */
  onNeedRefresh(): void;
  /** Первая установка: все файлы в кэше, дальше работает без сети. */
  onOfflineReady(): void;
  /** Перезагрузка страницы после переключения на новый SW. */
  reload(): void;
  /** Подсказка о новой версии сейчас на экране (не закрыта «Позже»). По умолчанию — да. */
  isUpdatePromptShown?(): boolean;
};

export type SwUpdater = {
  /** Активировать ждущую версию и перезагрузить страницу. */
  applyUpdate(): void;
};

export const SKIP_WAITING = { type: 'SKIP_WAITING' } as const;

export async function registerServiceWorker(
  container: ContainerLike,
  url: string,
  scope: string,
  handlers: SwHandlers,
): Promise<SwUpdater> {
  const registration = await container.register(url, { scope });
  let reloading = false;
  let updateRequested = false;
  let updateOffered = false;

  const reload = () => {
    if (reloading) return;
    reloading = true;
    handlers.reload();
  };
  const offerUpdate = () => {
    updateOffered = true;
    handlers.onNeedRefresh();
  };

  // Без просьбы пользователя перезагружаемся, только пока видна подсказка:
  // смена контроллера из-за другой вкладки не должна молча сбрасывать форму.
  container.addEventListener('controllerchange', () => {
    if (reloading) return;
    if (updateRequested) return reload();
    if (!updateOffered) return;
    if (handlers.isUpdatePromptShown?.() ?? true) reload();
    else offerUpdate();
  });

  const onInstalled = () => {
    if (container.controller) offerUpdate();
    else handlers.onOfflineReady();
  };

  const track = (worker: WorkerLike) => {
    if (worker.state === 'installed') {
      onInstalled();
      return;
    }
    worker.addEventListener('statechange', () => {
      if (worker.state === 'installed') onInstalled();
    });
  };

  // Версия, скачанная в прошлый визит и всё ещё ждущая.
  if (registration.waiting && container.controller) offerUpdate();
  else if (registration.installing) track(registration.installing);

  registration.addEventListener('updatefound', () => {
    if (registration.installing) track(registration.installing);
  });

  return {
    applyUpdate() {
      const waiting = registration.waiting;
      // Ждущего нет: новую версию уже активировала другая вкладка, и эта
      // страница работает под ней со старыми файлами — только перезагрузка.
      if (!waiting) return reload();
      updateRequested = true;
      waiting.postMessage(SKIP_WAITING);
    },
  };
}
