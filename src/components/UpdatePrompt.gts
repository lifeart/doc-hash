import { Component } from '@lifeart/gxt';
import { t } from '@/utils/t';
import type { PwaState } from '@/pwa/state';

// Подсказка «доступна новая версия» и «готово к работе без сети» (задача 0.6).
export class UpdatePrompt extends Component<{
  Args: { state: PwaState };
}> {
  onUpdate = () => {
    this.args.state.needRefresh = false;
    this.args.state.applyUpdate();
  };
  onLater = () => {
    this.args.state.needRefresh = false;
  };
  onClose = () => {
    this.args.state.offlineReady = false;
  };
  <template>
    {{#if @state.needRefresh}}
      <div
        role='status'
        class='fixed bottom-4 right-4 z-50 max-w-sm rounded-lg bg-white px-4 py-3 text-sm text-gray-900 shadow-lg print:hidden'
        data-test-pwa-update
      >
        <p>{{t.pwa_update_available}}</p>
        <div class='mt-2 flex justify-end gap-2'>
          <button
            type='button'
            class='rounded px-3 py-1 text-gray-700 hover:bg-gray-100'
            {{on 'click' this.onLater}}
          >{{t.pwa_update_later}}</button>
          <button
            type='button'
            class='rounded bg-blue-600 px-3 py-1 font-semibold text-white hover:bg-blue-500'
            data-test-pwa-update-now
            {{on 'click' this.onUpdate}}
          >{{t.pwa_update_now}}</button>
        </div>
      </div>
    {{/if}}
    {{#if @state.offlineReady}}
      <div
        role='status'
        class='fixed bottom-4 right-4 z-50 flex max-w-sm items-start gap-2 rounded-lg bg-white px-4 py-3 text-sm text-gray-900 shadow-lg print:hidden'
        data-test-pwa-offline-ready
      >
        <p class='flex-auto'>{{t.pwa_offline_ready}}</p>
        <button
          type='button'
          class='text-gray-500 hover:text-gray-900'
          aria-label={{t.pwa_close}}
          {{on 'click' this.onClose}}
        >×</button>
      </div>
    {{/if}}
  </template>
}
