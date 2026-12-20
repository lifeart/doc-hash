import { chromium } from "playwright";
import { startVite } from "./vite-server.mjs";
const server = startVite("preview", "4190");
const base = await server.url;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const emit = (name, buf) => {
  console.log(`SHOT-BEGIN ${name}`);
  const b64 = buf.toString("base64");
  for (let i = 0; i < b64.length; i += 4000) console.log(b64.slice(i, i + 4000));
  console.log(`SHOT-END ${name}`);
};
const section = (title) =>
  page.locator("section", { has: page.getByRole("heading", { name: title, level: 2 }) });
const shot = async (name, loc) =>
  emit(name, await (loc ?? page).screenshot({ fullPage: !loc, type: "jpeg", quality: 70 }));

await page.goto(base);
await page.waitForTimeout(1000);
await shot("start");

await page.getByText("Справочник подписантов", { exact: true }).click();
await page.getByRole("button", { name: "Добавить человека" }).click();
await page.getByLabel(/^Фамилия/).fill("Петров");
await page.getByLabel(/^Инициалы/).fill("П. П.");
await page.getByLabel(/^Должность/).fill("Главный инженер проекта");
await page.getByRole("button", { name: "Сохранить", exact: true }).click();
await page.locator("[data-test-signer-person]").selectOption({ label: "Петров П. П." }).catch(async () => {
  const options = await page.locator("[data-test-signer-person] option").allTextContents();
  await page.locator("[data-test-signer-person]").selectOption({ index: options.length - 1 });
});
await page.locator("[data-test-signer-from-directory] input").fill("ГИП");
await page.locator("[data-test-signer-from-directory] button").click();
await page.locator("[data-test-signer-row]").last().locator("select").selectOption({ index: 2 });
await page.getByRole("button", { name: "Добавить человека" }).click();
await page.waitForTimeout(300);
await shot("roles", section("Роли в проекте"));
await shot("people", section("Справочник подписантов"));

await page.locator("#algo-crc32").check();
await page.locator("#folder").setInputFiles("testdata/package/02-пакет с ошибками");
await page.getByRole("link", { name: "Скачать ИУЛ" }).waitFor({ timeout: 60000 });
await page.locator("[data-test-check-package]").click();
await page.locator("[data-test-check-summary]").waitFor();
await shot("check", section("Проверка пакета"));
await browser.close();
server.child.kill();
process.exit(0);
