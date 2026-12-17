// Прогон браузерных тестов (tests.html) в headless Chromium.
// Поднимает dev-сервер Vite, открывает /tests.html, ждёт QUnit.done
// (см. src/tests/ci-reporter.ts) и выходит с кодом 1, если есть упавшие тесты.
//
//   pnpm run test:browser
//   TEST_TIMEOUT_MS=300000 TEST_PORT=5180 pnpm run test:browser
//
// Нужен Chromium для Playwright: `pnpm exec playwright install chromium`.
import { chromium } from "playwright";
import { startVite } from "./vite-server.mjs";

const timeout = Number(process.env.TEST_TIMEOUT_MS ?? 120_000);
const port = process.env.TEST_PORT ?? "5179";

const server = startVite(null, port);

let browser;
let exitCode = 1;
try {
  const base = await server.url;
  const url = new URL("tests.html", base).href;

  browser = await chromium.launch();
  const page = await browser.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.stack || String(error));
  });
  page.on("console", (message) => {
    if (message.type() === "error") pageErrors.push(message.text());
  });

  console.log(`Opening ${url}`);
  await page.goto(url);

  let results;
  try {
    const handle = await page.waitForFunction(
      () => window.__qunitResults,
      null,
      {
        timeout,
        polling: 200,
      },
    );
    results = await handle.jsonValue();
  } catch (error) {
    console.error(`QUnit did not finish in ${timeout} ms.`);
    for (const text of pageErrors) console.error(text);
    throw error;
  }

  results.tests.forEach((test, index) => {
    const status = test.failed > 0 ? "not ok" : "ok";
    console.log(`${status} ${index + 1} ${test.module} > ${test.name}`);
    for (const error of test.errors) {
      console.log(error.replace(/^/gm, "    "));
    }
  });
  console.log(
    `\n# tests ${results.tests.length}, assertions ${results.total}, ` +
      `passed ${results.passed}, failed ${results.failed}, ${results.runtime} ms`,
  );

  const failedTests = results.tests.filter((test) => test.failed > 0).length;
  if (results.tests.length === 0) {
    console.error("No tests were run.");
    for (const text of pageErrors) console.error(text);
  } else if (failedTests > 0 || results.failed > 0) {
    console.error(`${failedTests} test(s) failed.`);
  } else {
    exitCode = 0;
  }
} catch (error) {
  console.error(error);
} finally {
  await browser?.close();
  server.child.kill();
}

process.exit(exitCode);
