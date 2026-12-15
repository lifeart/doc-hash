import { defineConfig, type Plugin } from "vite";
import { compiler, stripGXTDebug } from "@lifeart/gxt/compiler";
import babel from "vite-plugin-babel";
import { VitePWA } from "vite-plugin-pwa";

// CSP для приложения (задача 0.6). Только в продакшен-сборке и только в
// index.html: dev-сервер (HMR, ember-inspector) и tests.html живут без неё.
// 'wasm-unsafe-eval' нужен hash-wasm, blob: в worker-src — на будущее для воркеров из Blob.
// pdfjs (1.3) укладывается в эти правила: модульный воркер со своего адреса ('self'), без eval,
// данные PDF читаются из File по кускам, а не fetch'ем (connect-src 'self' хватает).
const CSP = [
  "default-src 'self'",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
].join("; ");

function contentSecurityPolicy(): Plugin {
  return {
    name: "doc-hash:csp",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        if (!ctx.path.endsWith("/index.html")) return html;
        const meta = `<meta http-equiv="Content-Security-Policy" content="${CSP}">`;
        const next = html.replace(/(<meta charset="UTF-8"\s*\/?>)/i, `$1\n    ${meta}`);
        if (next === html) throw new Error("CSP: <meta charset> not found in index.html");
        return next;
      },
    },
  };
}

export default defineConfig(({ mode }) => ({
  plugins: [
    mode === "production"
      ? (babel({
          babelConfig: {
            babelrc: false,
            configFile: false,
            plugins: [stripGXTDebug],
          },
        }) as any)
      : null,
    compiler(mode),
    contentSecurityPolicy(),
    VitePWA({
      // Регистрация и подсказка об обновлении — свои: src/pwa/register.ts.
      registerType: "prompt",
      injectRegister: false,
      // Манифест — public/site.webmanifest, плагин его не генерирует.
      manifest: false,
      // В dev-сервере (и в tests.html на нём) SW нет.
      devOptions: { enabled: false },
      workbox: {
        // Всё, что нужно приложению без сети: html, js (в т.ч. hash.worker
        // с hash-wasm внутри), mjs (воркер pdfjs, 1.3), css, иконки, манифест, шрифты и .wasm, если появятся.
        // ttf — DejaVu Sans для PDF-отчёта (1.5): грузится лениво, но без сети тоже нужен.
        globPatterns: ["**/*.{html,js,mjs,css,wasm,woff,woff2,ttf,png,svg,ico,webmanifest}"],
        // Тестовая страница и её бандл в кэш приложения не нужны.
        globIgnores: ["**/tests.html", "**/assets/tests-*"],
        navigateFallback: "index.html",
        navigateFallbackDenylist: [/\/tests\.html$/],
        cleanupOutdatedCaches: true,
        // Новая версия ждёт, пока пользователь нажмёт «Обновить».
        skipWaiting: false,
        clientsClaim: false,
        // Никаких рантайм-кэшей сторонних адресов: только свои файлы.
        runtimeCaching: [],
      },
    }),
  ],
  base: "",
  build: {
    rollupOptions: {
      input: {
        main: "index.html",
        tests: "tests.html",
      },
    },
  },
  resolve: {
    alias: [
      { find: /^@\/(.+)/, replacement: "/src/$1" },
    ],
  },
}));
