// Задача 0.6. Регистрация service worker и поток «доступна новая версия»
// на подделках ServiceWorkerContainer / Registration / ServiceWorker.
import { module, test } from 'qunit';
import {
  registerServiceWorker,
  shouldRegisterServiceWorker,
  SKIP_WAITING,
  type ContainerLike,
  type RegistrationLike,
  type SwHandlers,
  type WorkerLike,
} from '@/pwa/sw-update';

type Listener = () => void;

class FakeWorker implements WorkerLike {
  messages: unknown[] = [];
  private listeners: Listener[] = [];
  constructor(public state: string) {}
  postMessage(message: unknown) {
    this.messages.push(message);
  }
  addEventListener(_type: 'statechange', listener: Listener) {
    this.listeners.push(listener);
  }
  setState(state: string) {
    this.state = state;
    this.listeners.forEach((l) => l());
  }
}

class FakeRegistration implements RegistrationLike {
  installing: FakeWorker | null = null;
  waiting: FakeWorker | null = null;
  private listeners: Listener[] = [];
  addEventListener(_type: 'updatefound', listener: Listener) {
    this.listeners.push(listener);
  }
  /** Браузер нашёл новый sw.js и начал его ставить. */
  startUpdate() {
    const worker = new FakeWorker('installing');
    this.installing = worker;
    this.listeners.forEach((l) => l());
    return worker;
  }
  /** Установка закончилась, воркер ждёт. */
  finishInstall(worker: FakeWorker) {
    this.installing = null;
    this.waiting = worker;
    worker.setState('installed');
  }
}

class FakeContainer implements ContainerLike {
  registered: { url: string; scope: string }[] = [];
  private listeners: Listener[] = [];
  constructor(
    public controller: unknown,
    public registration = new FakeRegistration(),
  ) {}
  register(url: string, options: { scope: string }) {
    this.registered.push({ url, scope: options.scope });
    return Promise.resolve(this.registration);
  }
  addEventListener(_type: 'controllerchange', listener: Listener) {
    this.listeners.push(listener);
  }
  changeController() {
    this.controller = {};
    this.listeners.forEach((l) => l());
  }
}

function recorder() {
  const calls: string[] = [];
  const prompt = { shown: false };
  const handlers: SwHandlers = {
    onNeedRefresh: () => {
      prompt.shown = true;
      calls.push('needRefresh');
    },
    onOfflineReady: () => calls.push('offlineReady'),
    reload: () => calls.push('reload'),
    isUpdatePromptShown: () => prompt.shown,
  };
  return { calls, handlers, prompt };
}

/** Другая вкладка нажала «Обновить»: ждущий SW стал активным. */
function activateFromOtherTab(container: FakeContainer) {
  container.registration.waiting = null;
  container.changeController();
}

module('Node | pwa | shouldRegisterServiceWorker', function () {
  test('only in a production build served over http(s)', function (assert) {
    const prod = { prod: true, protocol: 'https:', hasServiceWorker: true };
    assert.true(shouldRegisterServiceWorker(prod));
    assert.true(shouldRegisterServiceWorker({ ...prod, protocol: 'http:' }));
    assert.false(
      shouldRegisterServiceWorker({ ...prod, prod: false }),
      'dev server and tests.html on it',
    );
    assert.false(
      shouldRegisterServiceWorker({ ...prod, protocol: 'file:' }),
      'Electron loads dist/index.html from disk',
    );
    assert.false(shouldRegisterServiceWorker({ ...prod, hasServiceWorker: false }));
  });
});

module('Node | pwa | registerServiceWorker', function () {
  test('registers with the given url and scope', async function (assert) {
    const container = new FakeContainer(null);
    const { handlers } = recorder();
    await registerServiceWorker(
      container,
      'https://example.test/doc-hash/sw.js',
      'https://example.test/doc-hash/',
      handlers,
    );
    assert.deepEqual(container.registered, [
      {
        url: 'https://example.test/doc-hash/sw.js',
        scope: 'https://example.test/doc-hash/',
      },
    ]);
  });

  test('first install reports offline-ready, not an update', async function (assert) {
    const container = new FakeContainer(null);
    const { calls, handlers } = recorder();
    await registerServiceWorker(container, 'sw.js', './', handlers);
    const worker = container.registration.startUpdate();
    assert.deepEqual(calls, []);
    container.registration.finishInstall(worker);
    assert.deepEqual(calls, ['offlineReady']);
  });

  test('worker already installing at registration is tracked', async function (assert) {
    const registration = new FakeRegistration();
    const worker = new FakeWorker('installing');
    registration.installing = worker;
    const container = new FakeContainer(null, registration);
    const { calls, handlers } = recorder();
    await registerServiceWorker(container, 'sw.js', './', handlers);
    registration.finishInstall(worker);
    assert.deepEqual(calls, ['offlineReady']);
  });

  test('new version while controlled asks before reloading', async function (assert) {
    const container = new FakeContainer({});
    const { calls, handlers } = recorder();
    const updater = await registerServiceWorker(container, 'sw.js', './', handlers);
    const worker = container.registration.startUpdate();
    container.registration.finishInstall(worker);
    assert.deepEqual(calls, ['needRefresh']);
    assert.deepEqual(worker.messages, [], 'nothing activated without the user');

    updater.applyUpdate();
    assert.deepEqual(worker.messages, [SKIP_WAITING]);
    assert.deepEqual(calls, ['needRefresh'], 'reload waits for controllerchange');

    container.changeController();
    container.changeController();
    assert.deepEqual(calls, ['needRefresh', 'reload'], 'reloads once');
  });

  test('version left waiting from an earlier visit is offered at once', async function (assert) {
    const registration = new FakeRegistration();
    const waiting = new FakeWorker('installed');
    registration.waiting = waiting;
    const container = new FakeContainer({}, registration);
    const { calls, handlers } = recorder();
    const updater = await registerServiceWorker(container, 'sw.js', './', handlers);
    assert.deepEqual(calls, ['needRefresh']);
    updater.applyUpdate();
    assert.deepEqual(waiting.messages, [SKIP_WAITING]);
  });

  test('controller change not requested by the user does not reload', async function (assert) {
    const container = new FakeContainer({});
    const { calls, handlers } = recorder();
    await registerServiceWorker(container, 'sw.js', './', handlers);
    container.changeController();
    assert.deepEqual(calls, []);
  });

  test('applyUpdate without a waiting worker reloads (another tab activated it)', async function (assert) {
    const container = new FakeContainer({});
    const { calls, handlers } = recorder();
    const updater = await registerServiceWorker(container, 'sw.js', './', handlers);
    updater.applyUpdate();
    updater.applyUpdate();
    container.changeController();
    assert.deepEqual(calls, ['reload'], 'once');
  });

  test('another tab activates the update while the prompt is shown: reload', async function (assert) {
    const container = new FakeContainer({});
    const { calls, handlers } = recorder();
    await registerServiceWorker(container, 'sw.js', './', handlers);
    const worker = container.registration.startUpdate();
    container.registration.finishInstall(worker);
    assert.deepEqual(calls, ['needRefresh']);

    activateFromOtherTab(container);
    assert.deepEqual(calls, ['needRefresh', 'reload']);
    assert.deepEqual(worker.messages, [], 'this tab sent nothing');
  });

  test('another tab activates it after "Позже": offer again, "Обновить" reloads', async function (assert) {
    const container = new FakeContainer({});
    const { calls, handlers, prompt } = recorder();
    const updater = await registerServiceWorker(container, 'sw.js', './', handlers);
    const worker = container.registration.startUpdate();
    container.registration.finishInstall(worker);
    prompt.shown = false; // «Позже»

    activateFromOtherTab(container);
    assert.deepEqual(calls, ['needRefresh', 'needRefresh'], 'no silent reload');

    updater.applyUpdate();
    assert.deepEqual(calls, ['needRefresh', 'needRefresh', 'reload']);
    assert.deepEqual(worker.messages, []);
  });
});
