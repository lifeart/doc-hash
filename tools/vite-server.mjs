// Запуск Vite через CLI (а не createServer из этого процесса): шим
// node_modules/.bin/vite выставляет NODE_PATH, без которого компилятор GXT
// не находит @babel/preset-typescript при раскладке pnpm.
import { spawn } from "node:child_process";

/** `vite [command] --host 127.0.0.1 --port <port>`; url — адрес из строки «Local:». */
export function startVite(command, port) {
  const args = [...(command ? [command] : []), "--host", "127.0.0.1", "--port", port];
  const child = spawn("vite", args, {
    stdio: ["ignore", "pipe", "pipe"],
    shell: process.platform === "win32",
  });
  const url = new Promise((resolve, reject) => {
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      // убрать ANSI-цвета и найти «Local: http://127.0.0.1:5179/»
      const plain = output.replace(/\u001b\[[0-9;]*m/g, "");
      const match = plain.match(/Local:\s+(http:\/\/\S+)/);
      if (match) resolve(match[1]);
    });
    child.stderr.on("data", (chunk) => process.stderr.write(chunk));
    child.on("error", reject);
    child.on("exit", (code) => {
      reject(new Error(`vite exited with code ${code} before start:\n${output}`));
    });
    setTimeout(() => reject(new Error("vite did not start in 60 s")), 60_000).unref();
  });
  return { child, url };
}
