import { vi } from 'vitest';

export function installAuthSyncEnvironment() {
  const channels = new Set();
  let tail = Promise.resolve();
  let nextId = 0;
  const request = vi.fn((_name, { signal }, callback) => {
    const task = tail.then(() => {
      signal?.throwIfAborted();
      return callback();
    });
    tail = task.catch(() => {});
    return task;
  });

  class Channel {
    constructor(name) {
      this.name = name;
      this.listeners = new Set();
      channels.add(this);
    }

    addEventListener(_type, listener) {
      this.listeners.add(listener);
    }
    removeEventListener(_type, listener) {
      this.listeners.delete(listener);
    }
    postMessage(data) {
      for (const channel of channels) {
        if (channel === this || channel.name !== this.name) continue;
        queueMicrotask(() => {
          if (!channels.has(channel)) return;
          for (const listener of channel.listeners) {
            listener({ data: structuredClone(data) });
          }
        });
      }
    }
    close() {
      channels.delete(this);
    }
  }

  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('navigator', { locks: { request } });
  vi.stubGlobal('BroadcastChannel', Channel);
  vi.stubGlobal('crypto', { randomUUID: () => `test-sync-${++nextId}` });
  return { channels, request };
}

export function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
