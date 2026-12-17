import { module, test } from 'qunit';
import { click, render, rerender } from '@lifeart/gxt/test-utils';
import { UpdatePrompt } from '@/components/UpdatePrompt';
import { PwaState } from '@/pwa/state';

module('Integration | components | UpdatePrompt', function () {
  test('hidden until a new version is waiting, then applies it', async function (assert) {
    const state = new PwaState();
    let applied = 0;
    state.applyUpdate = () => {
      applied++;
    };
    await render(<template><UpdatePrompt @state={{state}} /></template>);
    assert.dom('[data-test-pwa-update]').doesNotExist();
    assert.dom('[data-test-pwa-offline-ready]').doesNotExist();

    state.needRefresh = true;
    await rerender();
    assert.dom('[data-test-pwa-update]').exists();

    await click('[data-test-pwa-update-now]');
    assert.strictEqual(applied, 1);
    assert.dom('[data-test-pwa-update]').doesNotExist();
  });

  test('offline-ready notice can be closed', async function (assert) {
    const state = new PwaState();
    state.offlineReady = true;
    await render(<template><UpdatePrompt @state={{state}} /></template>);
    assert.dom('[data-test-pwa-offline-ready]').exists();
    await click('[data-test-pwa-offline-ready] button');
    assert.dom('[data-test-pwa-offline-ready]').doesNotExist();
  });
});
