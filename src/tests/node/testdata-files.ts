// Чтение файлов репозитория в чистых тестах: в node — с диска (из корня репозитория),
// в браузере (tests.html на dev-сервере Vite) — с того же dev-сервера.
import { skip, test } from 'qunit';

type NodeFs = { readFileSync(path: string): Uint8Array };

export const isNode = (): boolean =>
  typeof (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node === 'string';

/** Тест, который идёт только в node; в браузере пропускается. */
export const nodeTest = isNode() ? test : skip;

/** Байты файла по пути от корня репозитория. */
export async function readRepoFile(path: string): Promise<Uint8Array<ArrayBuffer>> {
  if (isNode()) {
    const specifier = 'node:fs';
    const fs = (await import(/* @vite-ignore */ specifier)) as NodeFs;
    return new Uint8Array(fs.readFileSync(path));
  }
  const url = '/' + path.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

/** Байты файла `testdata/package/<path>`. */
export function readTestdata(path: string): Promise<Uint8Array<ArrayBuffer>> {
  return readRepoFile(`testdata/package/${path}`);
}
