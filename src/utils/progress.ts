import 'decorator-transforms/globals'; // workaround for test bundling
import { tracked } from '@lifeart/gxt';
/** Прогресс в любых единицах; приложение считает в байтах по всему набору файлов. */
export class Progress {
  constructor(isActual: () => boolean, total: number, done = 0) {
    this.isActual = isActual;
    this.total = total;
    this.done = done;
  }
  @tracked done = 0;
  isActual: () => boolean;
  total = 0;
  get percents() {
    const value = this.total ? (this.done / this.total) * 100 : 0;
    if (!this.isActual() || value >= 100) return '100.00';
    return value.toFixed(2);
  }
}
