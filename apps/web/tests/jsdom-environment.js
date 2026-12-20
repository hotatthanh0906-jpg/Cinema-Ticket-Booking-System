import { builtinEnvironments } from 'vitest/environments';

export default {
  ...builtinEnvironments.jsdom,
  name: 'jsdom-node-fetch',
  async setup(testGlobal, options) {
    const NativeAbortController = testGlobal.AbortController;
    const NativeAbortSignal = testGlobal.AbortSignal;
    const environment = await builtinEnvironments.jsdom.setup(testGlobal, options);

    // Keep AbortSignal compatible with Node's native Request on Node 24+.
    // https://github.com/vitest-dev/vitest/issues/8374
    testGlobal.AbortController = NativeAbortController;
    testGlobal.AbortSignal = NativeAbortSignal;

    return environment;
  },
};
