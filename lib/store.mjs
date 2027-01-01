// The shelves: plain JSON files on the Sprite's own disk. The disk survives
// sleep, so the fridge remembers without a database.

import { mkdir, readFile, writeFile, rename, readdir, stat, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

export function makeStore(root) {
  const file = (kind, key) => path.join(root, kind, `${key}.json`);

  return {
    root,
    async read(kind, key) {
      try {
        return JSON.parse(await readFile(file(kind, key), 'utf8'));
      } catch {
        return null;
      }
    },
    async write(kind, key, value) {
      const target = file(kind, key);
      await mkdir(path.dirname(target), { recursive: true });
      const tmp = `${target}.${process.pid}.tmp`;
      await writeFile(tmp, JSON.stringify(value));
      await rename(tmp, target);
      return value;
    },
    // Keep a shelf from growing without end: past `most` files, the oldest go.
    async prune(kind, most) {
      const dir = path.join(root, kind);
      let names;
      try { names = (await readdir(dir)).filter((f) => f.endsWith('.json')); } catch { return 0; }
      if (names.length <= most) return 0;
      const aged = await Promise.all(names.map(async (f) => ({ f, at: (await stat(path.join(dir, f)).catch(() => ({ mtimeMs: 0 }))).mtimeMs })));
      aged.sort((a, b) => a.at - b.at);
      const out = aged.slice(0, names.length - most + Math.ceil(most / 10));
      await Promise.all(out.map((o) => unlink(path.join(dir, o.f)).catch(() => {})));
      return out.length;
    },
    async keys(kind) {
      try {
        return (await readdir(path.join(root, kind))).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
      } catch {
        return [];
      }
    },
  };
}

export const keyOf = (...parts) => createHash('sha1').update(parts.join('\n')).digest('hex').slice(0, 16);

// Run jobs a few at a time.
export async function pool(items, size, job) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await job(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}
