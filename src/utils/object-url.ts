// Держит одну blob:-ссылку на готовый документ и освобождает прежнюю при замене.
// Документ живёт только в памяти вкладки и не пишется ни в localStorage, ни в сеть.

export type ObjectUrlApi = {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
};

export class ObjectUrlHolder {
  private current = '';
  private readonly api: ObjectUrlApi;

  constructor(api: ObjectUrlApi = URL) {
    this.api = api;
  }

  get url(): string {
    return this.current;
  }

  /** Заменяет документ; `null` — убрать ссылку. Возвращает новую ссылку или ''. */
  set(blob: Blob | null): string {
    this.revoke();
    if (blob) {
      this.current = this.api.createObjectURL(blob);
    }
    return this.current;
  }

  revoke(): void {
    if (this.current) {
      this.api.revokeObjectURL(this.current);
      this.current = '';
    }
  }
}
