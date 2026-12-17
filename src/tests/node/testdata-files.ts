// Чтение файлов testdata/package в чистых тестах: в node — с диска (из корня репозитория),
// в браузере (tests.html на dev-сервере Vite) — с того же dev-сервера.

type NodeFs = { readFileSync(path: string): Uint8Array };

const isNode = (): boolean =>
  typeof (globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node === 'string';

/** Байты файла `testdata/package/<path>`. */
export async function readTestdata(path: string): Promise<Uint8Array<ArrayBuffer>> {
  if (isNode()) {
    const specifier = 'node:fs';
    const fs = (await import(/* @vite-ignore */ specifier)) as NodeFs;
    return new Uint8Array(fs.readFileSync(`testdata/package/${path}`));
  }
  const url = '/testdata/package/' + path.split('/').map(encodeURIComponent).join('/');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
