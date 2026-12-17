// Сквозные тесты собранного приложения: vite preview над dist/ и Chromium.
//
//   pnpm run build && pnpm run test:e2e
//
// Пакеты — testdata/package, ожидаемые замечания — testdata/package/expected.json.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, utimesSync } from "node:fs";
import { basename, join } from "node:path";
import { unzipSync, strFromU8 } from "fflate";
import { chromium } from "playwright";
import { startVite } from "../tools/vite-server.mjs";

const PACKAGE = "testdata/package";
const GOOD = "01-корректный пакет";
const BAD = "02-пакет с ошибками";
const TITLE = "Контрольные суммы, ИУЛ и проверка пакета проектной документации";
const expected = JSON.parse(readFileSync(join(PACKAGE, "expected.json"), "utf8"));
const hashes = new Map(expected.hashes.map((h) => [h.path, h]));

// Git не хранит время изменения, а на нём держится E04.
for (const e of JSON.parse(readFileSync("src/tests/fixtures/package-manifest.json", "utf8")).entries) {
  if (e.virtual) continue;
  const time = new Date(e.mtime);
  utimesSync(join(PACKAGE, e.path), time, time);
}

let server;
let browser;
let base;

before(async () => {
  server = startVite("preview", process.env.E2E_PORT ?? "4179");
  base = await server.url;
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
  server?.child.kill();
});

/** Новая страница с чистым хранилищем; ошибки страницы роняют тест. */
async function open(t) {
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.stack || String(error)));
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") t.diagnostic(`console.${message.type()}: ${message.text()}`);
  });
  t.after(async () => {
    await context.close();
    assert.deepEqual(errors, [], "ошибки на странице");
  });
  await page.goto(base);
  await page.getByRole("heading", { name: TITLE }).waitFor();
  return page;
}

/** CRC32 нужен проверке пакета (E05, W02); по умолчанию выбран только MD5. */
async function selectCrc32(page) {
  await page.locator("#algo-crc32").check();
}

/** Ссылка «Скачать ИУЛ» появляется, когда у всех файлов посчитаны суммы. */
async function waitForHashes(page) {
  await page.getByRole("link", { name: "Скачать ИУЛ" }).waitFor({ timeout: 60_000 });
}

async function downloadBytes(page, click) {
  const [download] = await Promise.all([page.waitForEvent("download"), click()]);
  return { name: download.suggestedFilename(), bytes: readFileSync(await download.path()) };
}

/** Замечания на экране: путь → коды правил. */
async function shownFindings(page) {
  return page.$$eval("[data-test-check-file]", (items) =>
    Object.fromEntries(
      items.map((li) => [
        li.querySelector("div").textContent.trim(),
        [...li.querySelectorAll("[data-test-finding]")].map((el) => el.dataset.testFinding).sort(),
      ]),
    ),
  );
}

/** Ожидаемые замечания для папки; профиль «Крым» добавляет W01 к длинным именам (как check.py). */
function expectedFindings(folder, profile) {
  const out = {};
  for (const [path, codes] of Object.entries(expected.expect)) {
    if (!path.startsWith(`${folder}/`)) continue;
    const want = [...codes];
    if (profile === "crimea" && basename(path).length > 44 && !path.endsWith(".sig")) want.push("W01_name_over_44");
    out[path] = want.sort();
  }
  return out;
}

async function checkFolder(page, folder) {
  await selectCrc32(page);
  await page.locator("#folder").setInputFiles(join(PACKAGE, folder));
  await waitForHashes(page);
  await page.locator("[data-test-check-package]").click();
  await page.locator("[data-test-check-summary]").waitFor();
}

function assertFindings(actual, folder, profile) {
  for (const [path, want] of Object.entries(expectedFindings(folder, profile))) {
    assert.deepEqual(actual[path] ?? [], want, path);
  }
}

test("ИУЛ: суммы файлов в предпросмотре, DOCX и окне печати", { timeout: 120_000 }, async (t) => {
  const page = await open(t);
  await page.locator("#object-name").fill("Тестовый объект");
  await page.locator("#designation").fill("ТСТ-01-ПЗ");
  await selectCrc32(page);
  const files = ["Раздел ПД №1 ПЗ ТСТ-01-ПЗ.pdf", "Раздел ПД №3 АР ТСТ-01-АР.pdf"];
  await page.locator("#file").setInputFiles(files.map((name) => join(PACKAGE, GOOD, name)));
  await waitForHashes(page);

  for (const name of files) {
    const { crc32, md5 } = hashes.get(`${GOOD}/${name}`);
    await page.getByText(crc32.toUpperCase()).first().waitFor();
    await page.getByText(md5).first().waitFor();
  }

  const docx = await downloadBytes(page, () => page.getByRole("link", { name: "Скачать ИУЛ" }).click());
  assert.match(docx.name, /\.docx$/);
  const text = strFromU8(unzipSync(docx.bytes)["word/document.xml"]).replace(/<[^>]+>/g, "");
  assert.ok(text.includes("ТСТ-01-ПЗ"), "обозначение в DOCX");
  for (const name of files) {
    const { crc32, md5 } = hashes.get(`${GOOD}/${name}`);
    assert.ok(text.includes(name), `${name} в DOCX`);
    assert.ok(text.includes(crc32.toUpperCase()), `CRC32 ${name} в DOCX`);
    assert.ok(text.includes(md5), `MD5 ${name} в DOCX`);
  }

  const [popup] = await Promise.all([page.waitForEvent("popup"), page.getByRole("button", { name: "Печать" }).click()]);
  await popup.getByText(files[0]).first().waitFor();
  await popup.getByText(hashes.get(`${GOOD}/${files[0]}`).crc32.toUpperCase()).first().waitFor();
});

test("проверка пакета без ошибок: замечаний нет", { timeout: 120_000 }, async (t) => {
  const page = await open(t);
  await checkFolder(page, GOOD);
  assertFindings(await shownFindings(page), GOOD, "federal");
  assert.match(await page.locator("[data-test-check-summary]").textContent(), /Ошибки: 0\./);
});

test("проверка пакета с ошибками: замечания как в expected.json, оба профиля", { timeout: 120_000 }, async (t) => {
  const page = await open(t);
  await checkFolder(page, BAD);
  assertFindings(await shownFindings(page), BAD, "federal");

  const orphans = await page.locator("[data-test-orphan-signature]").allTextContents();
  const wantOrphans = Object.entries(expectedFindings(BAD, "federal"))
    .filter(([, codes]) => codes.includes("E07_orphan_signature"))
    .map(([path]) => path);
  assert.deepEqual(orphans.map((s) => s.trim()).sort(), wantOrphans.sort());

  await page.locator("[data-test-profile=crimea]").click();
  assertFindings(await shownFindings(page), BAD, "crimea");
});

test("выгрузка результатов проверки: CSV, XLSX, PDF", { timeout: 120_000 }, async (t) => {
  const page = await open(t);
  await checkFolder(page, BAD);
  const button = (kind) => page.locator(`[data-test-export-button=${kind}]`);

  const csv = await downloadBytes(page, () => button("csv").click());
  assert.match(csv.name, /\.csv$/);
  assert.ok(new TextDecoder().decode(csv.bytes).includes("Раздел ПД №9 ПБ ТСТ-01-ПБ.pdf"), "файл пакета в CSV");

  const xlsx = await downloadBytes(page, () => button("xlsx").click());
  assert.match(xlsx.name, /\.xlsx$/);
  assert.ok(unzipSync(xlsx.bytes)["xl/workbook.xml"], "XLSX — книга Excel");

  const pdf = await downloadBytes(page, () => button("pdf").click());
  assert.match(pdf.name, /\.pdf$/);
  assert.equal(strFromU8(pdf.bytes.subarray(0, 5)), "%PDF-");
  assert.equal(await page.locator("[data-test-export-error]").count(), 0);
});

test("справочник подписантов сохраняется после перезагрузки", { timeout: 60_000 }, async (t) => {
  const page = await open(t);
  const openDirectory = () => page.getByText("Справочник подписантов", { exact: true }).click();
  await openDirectory();
  await page.getByRole("button", { name: "Добавить человека" }).click();
  await page.getByLabel("Фамилия").fill("Тестов");
  await page.getByRole("button", { name: "Сохранить", exact: true }).click();
  await page.locator("[data-test-person-row]", { hasText: "Тестов" }).waitFor();
  // Запись в IndexedDB асинхронная: ждём её, прежде чем перезагружать.
  await page.waitForFunction(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open("doc-hash");
        request.onsuccess = () => {
          const get = request.result.transaction("kv").objectStore("kv").get("people/v1");
          get.onsuccess = () => resolve(get.result?.length === 1);
          get.onerror = () => resolve(false);
        };
        request.onerror = () => resolve(false);
      }),
  );

  await page.reload();
  await openDirectory();
  await page.locator("[data-test-person-row]", { hasText: "Тестов" }).waitFor();
});

test("офлайн: после первого открытия приложение загружается и считает суммы без сети", { timeout: 120_000 }, async (t) => {
  const page = await open(t);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.context().setOffline(true);
  await page.reload();
  await page.getByRole("heading", { name: TITLE }).waitFor();
  assert.ok(await page.evaluate(() => navigator.serviceWorker.controller !== null), "страница из кэша SW");

  await selectCrc32(page);
  const name = "Раздел ПД №2 ПЗУ ТСТ-01-ПЗУ.pdf";
  await page.locator("#file").setInputFiles(join(PACKAGE, GOOD, name));
  await waitForHashes(page);
  await page.getByText(hashes.get(`${GOOD}/${name}`).crc32.toUpperCase()).first().waitFor();
});
