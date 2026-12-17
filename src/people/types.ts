// Справочник подписантов: типы. Хранится только на устройстве (IndexedDB).

/** Обработанная картинка факсимиле: PNG и её размер в пикселях. */
export type Facsimile = {
  png: Uint8Array;
  width: number;
  height: number;
};

export type Person = {
  id: string;
  /** Фамилия — обязательна. */
  lastName: string;
  /** Инициалы или имя и отчество, как писать в ИУЛ после фамилии. */
  initials: string;
  position: string;
  /** Роль по умолчанию при добавлении в ИУЛ («Разработал», «ГИП» …). */
  defaultRole: string;
  facsimile: Facsimile | null;
  /** Масштаб подписи в ИУЛ, % (SCALE_MIN–SCALE_MAX). */
  signatureScale: number;
  /** Неактивного нельзя добавить подписантом, но он остаётся в справочнике. */
  inactive: boolean;
};

/** Как заполнить «Дату подписания»: пусто (живая подпись), сегодня или вручную. */
export type SigningDateMode = 'empty' | 'today' | 'manual';
