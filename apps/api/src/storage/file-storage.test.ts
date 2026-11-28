import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { describe, expect, it } from 'vitest';
import { LocalFileStorage, storageKey, StorageNotFoundError } from './file-storage.js';

const root = mkdtempSync(join(tmpdir(), 'devflow-storage-unit-'));
const storage = new LocalFileStorage(root);
const key = () => storageKey(randomUUID(), randomUUID());

describe('LocalFileStorage', () => {
  it('round-trips a file and deletes it idempotently', async () => {
    const k = key();
    await storage.put(k, Readable.from(['hello ', 'world']));
    expect(await text(await storage.get(k))).toBe('hello world');
    await storage.delete(k);
    await storage.delete(k);
    await expect(storage.get(k)).rejects.toBeInstanceOf(StorageNotFoundError);
  });

  it('leaves nothing behind when the incoming stream fails', async () => {
    const k = key();
    const failing = new Readable({
      read() {
        this.push('partial');
        this.destroy(new Error('client went away'));
      },
    });
    await expect(storage.put(k, failing)).rejects.toThrow('client went away');
    const dir = join(root, k.split('/')[0] ?? '');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('deletes a whole workspace prefix', async () => {
    const workspaceId = randomUUID();
    const a = storageKey(workspaceId, randomUUID());
    const b = storageKey(workspaceId, randomUUID());
    await storage.put(a, Readable.from(['a']));
    await storage.put(b, Readable.from(['b']));
    await storage.deletePrefix(workspaceId);
    expect(existsSync(join(root, workspaceId))).toBe(false);
  });

  it.each(['../escape', `${randomUUID()}/../../etc`, 'a/b', '', `${randomUUID()}/x.txt`])(
    'rejects the key %j',
    async (bad) => {
      await expect(storage.put(bad, Readable.from(['x']))).rejects.toThrow('Invalid storage key');
      await expect(storage.get(bad)).rejects.toThrow('Invalid storage key');
    },
  );

  it('only builds keys from two UUIDs', () => {
    expect(() => storageKey('../x', randomUUID())).toThrow('Invalid storage key');
  });
});
