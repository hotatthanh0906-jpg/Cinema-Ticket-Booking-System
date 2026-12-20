import { builtinEnvironments } from 'vitest/environments';

export default {
  ...builtinEnvironments.jsdom,
  name: 'jsdom-node-fetch',
  async setup(testGlobal, options) {
    const NativeAbortController = testGlobal.AbortController;
    const NativeAbortSignal = testGlobal.AbortSignal;
    const storageNames = ['localStorage', 'sessionStorage'];
    const storageDescriptors = storageNames.map((name) => [
      name,
      Object.getOwnPropertyDescriptor(testGlobal, name),
    ]);
    const environment = await builtinEnvironments.jsdom.setup(testGlobal, options);

    // Keep AbortSignal compatible with Node's native Request on Node 24+.
    // https://github.com/vitest-dev/vitest/issues/8374
    testGlobal.AbortController = NativeAbortController;
    testGlobal.AbortSignal = NativeAbortSignal;

    // Vitest 3 can retain Node's native storage alongside jsdom's Storage class.
    // Keep both storage objects in the same realm as their browser prototype.
    for (const name of storageNames) {
      Object.defineProperty(testGlobal, name, {
        configurable: true,
        enumerable: true,
        writable: true,
        value: testGlobal.jsdom.window[name],
      });
    }

    return {
      async teardown(global) {
        try {
          await environment.teardown(global);
        } finally {
          for (const [name, descriptor] of storageDescriptors) {
            if (descriptor) {
              Object.defineProperty(global, name, descriptor);
            } else {
              delete global[name];
            }
          }
        }
      },
    };
  },
};
