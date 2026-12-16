# AGENTS.md — doc-hash

Инструкция для ИИ-агентов и разработчиков. Читать целиком перед первой задачей.

## Что это за проект
doc-hash (https://lifeart.github.io/doc-hash/) — бесплатное веб-приложение, которое считает контрольные суммы файлов проектной документации (ПД) и формирует информационно-удостоверяющий лист (ИУЛ, а по ГОСТ Р 21.101-2026 — удостоверяющий лист, УЛ). Пользователи — ГИПы, проектировщики, выпускающие отделы, подрядчики. Всё работает в браузере, файлы никуда не отправляются.

Куда идём: от «калькулятора ИУЛ» к **проверке пакета ПД перед подачей в экспертизу** без загрузки файлов в сеть. Потом — сверка подписей .sig, УЛ по форме 15, реестр проекта. Подробно: `docs/agents/plan.md`, исследование целиком: `docs/agents/research.md`.

## Принципы (не нарушать)
1. **Offline-first и приватность.** Никаких запросов к серверам с данными пользователя. Новый код не делает fetch наружу. Цель — CSP `connect-src 'self'`. Исключение в будущем только явная кнопка «проверить отзыв сертификата» (этап 2).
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
npx tsc --noEmit               # типы (сейчас чисто)
npx pnpm@8 build               # tsc && vite build
npx pnpm@8 run test:node       # чистые тесты без браузера: qunit + tsx, src/tests/node/**/*-test.ts
npx pnpm@8 run test:browser    # tests.html в headless Chromium (Playwright); один раз: npx pnpm@8 exec playwright install chromium
npx qunit --require tsx 'spec/*-test.ts'   # спецификации, пока модули не написаны — упадут на импорте
```

## Карта кода (коммит e68bded)
| Файл | Что делает | Известные проблемы |
|---|---|---|
| `src/App.gts` | Корневой компонент: форма, выбор алгоритмов, расчёт, DOCX, печать | Несколько алгоритмов только с зажатым Shift (`allowMultiHashMode`); каждый алгоритм читает файл заново (`calcFileHashes`); DOCX как data URL пишется в localStorage (`setFileLink`); часовой пояс Москвы зашит |
| `src/utils/constants.ts` | `AlgorithmType`, `getHash` | FileReader по 64 МБ в основном потоке с `delay(10)`; общий объект `HashFunctions` не даёт считать параллельно; CRC32 строчными |
| `src/utils/file-manager.ts` | `FileDTO`, `DocumentDTO`, набор файлов | Ключ `name_size_lastModified` без пути; `removeFile` удаляет несуществующий ключ |
| `src/utils/persisted.ts` | localStorage с префиксом `doc-hash-persisted/` | Ошибки записи глотаются |
| `src/utils/progress.ts` | Прогресс в кусках | Файл < 64 МБ считается одним куском |
| `src/utils/document-creator.ts` | DOCX ИУЛ через `docx` | — |
| `src/report/` | Выгрузка результатов проверки (1.5): перечень для заключения в CSV/XLSX (`register.ts`, `csv.ts`, `xlsx.ts` на `fflate`), отчёт о готовности в PDF (`readiness*.ts`, свой писатель `pdf/` со встроенным DejaVu Sans из `fonts/`). `export.ts` грузится лениво | Шрифт урезан до латиницы и кириллицы: другие символы в PDF станут «?» |
| `src/utils/document-patcher.ts`, `public/template_1.docx` | Не используются | — |
| `src/people/` | Справочник подписантов и факсимиле: `types.ts`, `directory.ts` (правка, резервная копия JSON, слияние), `signers.ts` (подписанты ИУЛ, старый формат `{role,lastName}`, даты), `image.ts` + `png.ts` (обрезка, фон, уменьшение, PNG — чистые функции над RGBA), `fit.ts` (`fitSignature`: 30×10 мм при 100 %, предел 40×15 мм), `iul-geometry.ts` (графа «Подпись» в .docx, строка 14 мм), `store.ts` (IndexedDB), `decode.ts` (холст, только браузер). UI: `PeopleDirectory.gts`, `PersonEditor.gts`, `SignaturePad.gts` | Факсимиле — не УКЭП, только на устройстве |
| `src/components/*.gts` | Формы, список ролей, печать | `FileForm` — только `<input type=file multiple>`, без папок и drag-and-drop |
| `src/web-component.ts` | `<doc-hash>` веб-компонент | — |
| `src/tests/` | QUnit: `node/` — чистые (node и браузер), `unit/`, `integration/` — только браузер (`tests.html`); `ci-reporter.ts` отдаёт итог в `window.__qunitResults` для `tools/test-browser.mjs` | — |
| `vite.config.mts` | Сборка, `tests.html` входит в `build.rollupOptions.input` | — |
| `.github/workflows/` | `test.yml` — tsc, сборка, test:node, test:browser на каждый PR; `static.yml` — деплой на GitHub Pages только после `test.yml` | — |
| `index.html`, `public/site.webmanifest` | Манифест; CSP вставляется только в продакшен-сборку (`vite.config.mts`, плагин `doc-hash:csp`) | — |
| `src/pwa/`, `src/components/UpdatePrompt.gts` | Service worker (`vite-plugin-pwa`, precache всех файлов приложения), регистрация только в продакшене по http(s), подсказка «доступна новая версия» (0.6) | Новый ассет вне `globPatterns` в `vite.config.mts` не попадёт в офлайн-кэш |

Целевая структура (новые модули — контракты в `docs/agents/reference/` и в задачах):
```
src/utils/checksum.ts      formatCrc32, compareCrc32              (0.4)
src/utils/hash-core.ts     hashBlob: один проход, свои хэшеры     (0.3)
src/workers/hash.worker.ts обёртка над hash-core + пул            (0.3)
src/utils/storage.ts       IndexedDB                              (0.2)
src/utils/iul-values.ts    parseSize, parseChangedAt              (1.1)
src/rules/types.ts         PackageEntry, Finding, RuleCode        (1.1)
src/rules/engine.ts        checkPackage                           (1.1–1.4)
src/rules/config.ts        расширения, 80 МБ, пределы профилей, версия правил (1.2)
src/scan/                  сканер пакета: папка → PackageEntry[]  (0.5, 1.3)
```

## Как брать задачу
1. Задачи лежат в `docs/agents/tasks/`, порядок: 0.1 → 0.2 → 0.3 → 0.4 → 0.5 → 0.6 → 1.1 → … → 1.6. Зависимости указаны в каждой.
2. Одна задача — одна ветка и один PR. Название ветки `task/0-3-hash-worker`.
3. Прочитать «Готово, когда» и тесты задачи до начала работы.
4. Тесты-спецификации лежат в `spec/` (в корне репозитория, вне `tsconfig` include, чтобы не ломать `tsc` и сборку) и не подключены к общему прогону, потому что импортируют ещё не написанные модули. Когда задача реализует модуль — перенести её спецификации в `src/tests/node/` (чистые тесты: идут и в node через `test:node`, и в браузере — glob уже подключён в `src/tests/index.ts`) и сделать их зелёными. Тесты компонентов — как раньше, в `src/tests/unit/` и `integration/`. Менять ожидания в спецификации можно только с объяснением в PR.
5. `docs/agents/reference/` — эталонная реализация контрактов, на которой спецификации проверены (18/18). Её можно взять за основу, но код должен соответствовать стилю проекта.

## Правила для кода
- TypeScript strict, без `any` в новом коде. Чистая логика (правила, разбор, форматирование) — без DOM и без GXT, чтобы тестировалась в node.
- Новые зависимости только локальные и без сети во время работы. Допустимые: `vite-plugin-pwa`, `idb-keyval` или `dexie`, `pdfjs-dist`, `fflate`, `pkijs`/`asn1js` (этап 2), `tsx` (dev). Другое — с обоснованием в PR.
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
