// Прогон браузерных тестов (tests.html) в headless Chromium.
// Поднимает dev-сервер Vite, открывает /tests.html, ждёт QUnit.done
// (см. src/tests/ci-reporter.ts) и выходит с кодом 1, если есть упавшие тесты.
//
//   pnpm run test:browser
//   TEST_TIMEOUT_MS=300000 TEST_PORT=5180 pnpm run test:browser
//
// Нужен Chromium для Playwright: `pnpm exec playwright install chromium`.
//
// Vite запускается через CLI (а не createServer из этого процесса): шим
// node_modules/.bin/vite выставляет NODE_PATH, без которого компилятор GXT
// не находит @babel/preset-typescript при раскладке pnpm.
import { spawn } from "node:child_process";
import { chromium } from "playwright";

const timeout = Number(process.env.TEST_TIMEOUT_MS ?? 120_000);
const port = process.env.TEST_PORT ?? "5179";

function startVite() {
  const child = spawn("vite", ["--host", "127.0.0.1", "--port", port], {
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  const url = new Promise((resolve, reject) => {
    let output = "";
    const onData = (chunk) => {
      output += chunk.toString();
      // убрать ANSI-цвета и найти «Local: http://127.0.0.1:5179/»
      const plain = output.replace(/\u001b\[[0-9;]*m/g, "");
      const match = plain.match(/Local:\s+(http:\/\/\S+)/);
      if (match) resolve(match[1]);
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", (chunk) => {
      process.stderr.write(chunk);
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      reject(
        new Error(`vite exited with code ${code} before start:\n${output}`),
      );
    });
    setTimeout(
      () => reject(new Error("vite did not start in 60 s")),
      60_000,
    ).unref();
  });
  return { child, url };
}

const server = startVite();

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
  exitCode = 1;
} finally {
  await browser?.close();
  server.child.kill();
}

process.exit(exitCode);
