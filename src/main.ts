import "glint-environment-gxt";
import "decorator-transforms/globals";
import "./style.css";

import { renderComponent, type ComponentReturnType } from "@lifeart/gxt";
// @ts-ignore unknown module import
import App from "./App.gts";
// @ts-ignore unknown module import
import { UpdatePrompt } from "./components/UpdatePrompt.gts";
import { PwaState } from "./pwa/state";
import { setupServiceWorker } from "./pwa/register";

if (import.meta.env.DEV) {
  // @ts-ignore wrong dts
  await import('@lifeart/gxt/ember-inspector');
}

renderComponent(
  new App({}) as unknown as ComponentReturnType,
  document.getElementById("app")!
);

// Офлайн-режим и подсказка об обновлении (задача 0.6). Отдельный корень,
// а не часть App: веб-компонент <doc-hash> рендерит App без SW.
const pwaState = new PwaState();
const pwaRoot = document.createElement("div");
document.body.appendChild(pwaRoot);
renderComponent(
  new UpdatePrompt({ state: pwaState }) as unknown as ComponentReturnType,
  pwaRoot
);
setupServiceWorker(pwaState);
