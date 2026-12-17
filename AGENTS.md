# AGENTS.md — doc-hash

Инструкция для ИИ-агентов и разработчиков. Читать целиком перед первой задачей.

## Что это за проект
doc-hash (https://lifeart.github.io/doc-hash/) — бесплатное веб-приложение для проектной документации (ПД): считает контрольные суммы файлов, формирует информационно-удостоверяющий лист (ИУЛ, а по ГОСТ Р 21.101-2026 — удостоверяющий лист, УЛ) и проверяет пакет перед подачей в экспертизу. Пользователи — ГИПы, проектировщики, выпускающие отделы, подрядчики. Всё работает в браузере, файлы никуда не отправляются.

Этапы 0 и 1 (офлайн, проверка пакета) сделаны. Дальше — сверка подписей .sig, УЛ по форме 15, реестр проекта: `docs/agents/plan.md`. Исследование целиком: `docs/agents/research.md`.

## Принципы (не нарушать)
1. **Offline-first и приватность.** Никаких запросов к серверам с данными пользователя. Новый код не делает fetch наружу. В продакшен-сборке действует CSP `connect-src 'self'`. Исключение в будущем только явная кнопка «проверить отзыв сертификата» (этап 2).
2. **Без бэкенда и аккаунтов.** Хранение — IndexedDB и файлы пользователя.
3. **Большие файлы.** Файлы до десятков ГБ (IFC). Не читать файл целиком в память, не читать его несколько раз. Хэширование — потоком, в Web Worker.
4. **Проверка ≠ юридическая проверка.** Всё, что doc-hash говорит о подписях без сети, помечается как предварительная проверка.
5. **Не выдумывать нормы.** Каждое правило проверки ссылается на источник (`docs/agents/rules.md`). Если источника нет — это предупреждение (W), а не ошибка (E), или вопрос владельцу.
6. **Русский интерфейс.** Тексты в `src/utils/t.ts`.

## Стек и команды
- GXT (`@lifeart/gxt` 0.0.58, компоненты `.gts`), TypeScript 5.9 strict, Vite 8, Tailwind 3, hash-wasm, docx 9, QUnit 3 + qunit-dom.
- Менеджер пакетов — pnpm, лок-файл версии 6.0: используйте `npx pnpm@8`. Electron при установке не нужен: `ELECTRON_SKIP_BINARY_DOWNLOAD=1`.

```bash
ELECTRON_SKIP_BINARY_DOWNLOAD=1 npx pnpm@8 install --frozen-lockfile
npx pnpm@8 dev                 # приложение: http://localhost:5173/, тесты в браузере: /tests.html
npx tsc --noEmit               # типы
npx pnpm@8 build               # tsc && vite build
npx pnpm@8 run test:node       # чистые тесты без браузера: qunit + tsx, src/tests/node/**/*-test.ts
npx pnpm@8 run test:browser    # tests.html в headless Chromium (Playwright); один раз: npx pnpm@8 exec playwright install chromium
```

## Карта кода
| Файл | Что делает | Известные проблемы |
|---|---|---|
| `src/App.gts` | Корневой компонент: форма, выбор алгоритмов, расчёт, DOCX, печать | — |
| `src/utils/hash-core.ts`, `src/workers/` | `hashBlob`: все выбранные алгоритмы за один проход по потоку; `hash.worker.ts` и пул `hash-pool.ts` | — |
| `src/utils/constants.ts`, `checksum.ts` | `AlgorithmType`, выбор алгоритмов, `formatHash`; `formatCrc32`, `compareCrc32` | — |
| `src/utils/file-manager.ts` | `FileDTO` с `relativePath`, набор файлов, ключ по пути | — |
| `src/utils/persisted.ts`, `storage.ts` | localStorage с префиксом `doc-hash-persisted/`, ошибки записи — через `onWriteError`; обёртка над IndexedDB (`idb-keyval`) | — |
| `src/utils/time-zone.ts` | Часовой пояс дат из настройки `timeZone`, по умолчанию Europe/Moscow | Экрана для настройки нет |
| `src/utils/iul-values.ts` | Разбор размера и дат, как их пишут в УЛ | — |
| `src/utils/document-creator.ts` | DOCX ИУЛ через `docx` | — |
| `src/rules/` | Движок `checkPackage` над `PackageEntry[]` (контракт и правила — `docs/agents/rules.md`) | — |
| `src/scan/` | Сканер пакета: выбор файлов, папка, перетаскивание → `PackageEntry[]`; `.ИУЛ.json` рядом с документом, факты PDF через pdfjs (`pdf-facts.ts`), разбор .sig (`signature-info.ts`, ASN.1 — `src/utils/der.ts`) | Данные УЛ — только из `.ИУЛ.json`, текст УЛ не разбирается |
| `src/report/` | Выгрузка результатов проверки: перечень для заключения в CSV/XLSX (`register.ts`, `csv.ts`, `xlsx.ts` на `fflate`), отчёт о готовности в PDF (`readiness*.ts`, свой писатель `pdf/` со встроенным DejaVu Sans из `fonts/`). `export.ts` грузится лениво | Шрифт урезан до латиницы и кириллицы: другие символы в PDF станут «?» |
| `src/utils/document-patcher.ts`, `public/template_1.docx` | Не используются | — |
| `src/people/` | Справочник подписантов и факсимиле: `types.ts`, `directory.ts` (правка, резервная копия JSON, слияние), `signers.ts` (подписанты ИУЛ, старый формат `{role,lastName}`, даты), `image.ts` + `png.ts` (обрезка, фон, уменьшение, PNG — чистые функции над RGBA), `fit.ts` (`fitSignature`: 30×10 мм при 100 %, предел 40×15 мм), `iul-geometry.ts` (графа «Подпись» в .docx, строка 14 мм), `store.ts` (IndexedDB), `decode.ts` (холст, только браузер). UI: `PeopleDirectory.gts`, `PersonEditor.gts`, `SignaturePad.gts` | Факсимиле — не УКЭП, только на устройстве |
| `src/components/*.gts` | Формы, список ролей, печать, выбор файлов и папки (`FileForm`), экран «Проверка пакета» (`PackageCheck`) | — |
| `src/web-component.ts` | `<doc-hash>` веб-компонент | — |
| `src/tests/` | QUnit: `node/` — чистые (node и браузер), `unit/`, `integration/` — только браузер (`tests.html`); `ci-reporter.ts` отдаёт итог в `window.__qunitResults` для `tools/test-browser.mjs` | — |
| `vite.config.mts` | Сборка, `tests.html` входит в `build.rollupOptions.input` | — |
| `.github/workflows/` | `test.yml` — tsc, сборка, test:node, test:browser на каждый PR; `static.yml` — деплой на GitHub Pages только после `test.yml` | — |
| `index.html`, `public/site.webmanifest` | Манифест; CSP вставляется только в продакшен-сборку (`vite.config.mts`, плагин `doc-hash:csp`) | — |
| `src/pwa/`, `src/components/UpdatePrompt.gts` | Service worker (`vite-plugin-pwa`, precache всех файлов приложения), регистрация только в продакшене по http(s), подсказка «доступна новая версия» | Новый ассет вне `globPatterns` в `vite.config.mts` не попадёт в офлайн-кэш |

## Как брать задачу
1. Спецификации задач этапов 0 и 1 — `docs/agents/tasks/` (все выполнены). Новую задачу оформлять так же: что сделать, тесты, «Готово, когда».
2. Одна задача — одна ветка и один PR. Название ветки `task/0-3-hash-worker`.
3. Прочитать «Готово, когда» и тесты задачи до начала работы.
4. Чистые тесты — в `src/tests/node/`: идут и в node через `test:node`, и в браузере (glob подключён в `src/tests/index.ts`). Тесты компонентов — в `src/tests/unit/` и `integration/`. Менять ожидания в существующих тестах можно только с объяснением в PR.

## Правила для кода
- TypeScript strict, без `any` в новом коде. Чистая логика (правила, разбор, форматирование) — без DOM и без GXT, чтобы тестировалась в node.
- Новые зависимости только локальные и без сети во время работы, каждая — с обоснованием в PR. Для этапа 2 заранее допустимы `pkijs`/`asn1js`.
- Тексты интерфейса — в `t.ts`. Даты для пользователя — в его часовом поясе, по умолчанию Europe/Moscow.
- Не коммитить реальные документы заказчиков, реальные подписи, ключи и сертификаты. Тестовые данные — только из `testdata/` (вымышленные).

## Тестовые данные
- `testdata/package/` — два вымышленных пакета: `01-корректный пакет` (ошибок нет) и `02-пакет с ошибками` (15 видов замечаний). У разделов есть `.ИУЛ.pdf`, `.ИУЛ.json` (данные УЛ) и тестовые подписи `.sig` (RSA, не УКЭП).
- `src/tests/fixtures/package-manifest.json` — факты о каждом файле (размер, время изменения, CRC32, текстовый слой, данные УЛ). Движок правил тестируется на нём, файлы читать не нужно.
- `src/tests/fixtures/expected.json` — какие правила должны сработать на каждом файле и хэши всех файлов.
- `src/tests/fixtures/real-samples.json` — как реально записаны суммы, размеры и даты в 6 опубликованных ИУЛ и 2 заключениях.
- `tools/testset/` — `gen.py` (пересобрать набор), `build_manifest.py`, `restore_mtimes.py`, `check.py` (эталонная проверка на Python).
- **Время изменения файлов теряется в git и zip.** Перед ручной проверкой на `testdata/package` выполните `python3 tools/testset/restore_mtimes.py`.

## Готово, когда (для любой задачи)
- `npx tsc --noEmit` чистый, тесты задачи зелёные, старые тесты не сломаны.
- Новое поведение покрыто тестом; правило проверки — тестом на `package-manifest.json`.
- Нет новых сетевых запросов.
- В PR: что было, что стало, как проверить руками.

## Когда спрашивать владельца
Открытые вопросы — `docs/agents/open-questions.md`. Не решать их молча: если задача упирается в один из них, сделать безопасный вариант по умолчанию и написать об этом в PR.
