import { tracked } from '@lifeart/gxt';

// Состояние подсказок PWA для UpdatePrompt; заполняется из src/pwa/register.ts.
export class PwaState {
  @tracked needRefresh = false;
  @tracked offlineReady = false;
  applyUpdate: () => void = () => {};
}
