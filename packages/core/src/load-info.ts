import type { SkipperLoadSource, TestMetadata } from './types';

export interface LoadInfo {
  source: SkipperLoadSource;
  /** normalized testId → optional spreadsheet columns */
  details: Record<string, TestMetadata>;
}

// Setup and report run in the same process in every plugin, but not always in the same
// module registry, so the last load is kept on globalThis.
const KEY = Symbol.for('skipper.loadInfo');
const store = globalThis as unknown as { [KEY]?: LoadInfo };

export const setLoadInfo = (info: LoadInfo | undefined): void => {
  store[KEY] = info;
};
export const getLoadInfo = (): LoadInfo | undefined => store[KEY];
