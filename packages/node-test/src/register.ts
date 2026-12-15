/**
 * Preload (`node --require`) that wraps node:test's `test` and `it`: a disabled test body is
 * replaced by `t.skip()`. `t.skip()` inside a `beforeEach` hook would still run the body, so
 * the wrap is the only way to skip. Does nothing unless the launcher set SKIPPER_CACHE_FILE.
 */
import * as fs from 'fs';
import * as path from 'path';
import { createRequire, syncBuiltinESMExports } from 'module';
import { SkipperResolver, buildTestId } from '@get-skipper/core';

type Fn = (...args: unknown[]) => unknown;
interface Ctx {
  name: string;
  fullName?: string;
  filePath?: string;
  skip(message?: string): void;
}

const cacheFile = process.env.SKIPPER_CACHE_FILE;
if (cacheFile) {
  const resolver = SkipperResolver.fromJSON(JSON.parse(fs.readFileSync(cacheFile, 'utf8')));
  const discovered: string[] = [];
  const nodeTest = createRequire(__filename)('node:test') as Record<string, Fn> & Fn;

  // Returns true when the test is disabled (and has been skipped).
  const gate = (t: Ctx): boolean => {
    const titles = (t.fullName ?? t.name).split(' > ');
    const id = buildTestId(t.filePath ?? process.argv[1] ?? '', titles);
    discovered.push(id);
    if (resolver.isTestEnabled(id)) return false;
    t.skip('[skipper] Test disabled');
    return true;
  };

  // Keep the arity: node:test treats a 2-parameter function as callback style.
  const wrapFn = (fn: Fn): Fn =>
    fn.length >= 2
      ? function (this: unknown, t: unknown, done: unknown) {
          return gate(t as Ctx) ? (done as Fn)() : fn.call(this, t, done);
        }
      : function (this: unknown, t: unknown) {
          return gate(t as Ctx) ? undefined : fn.call(this, t);
        };

  const wrapTest = (orig: Fn): Fn =>
    Object.assign(function (this: unknown, ...args: unknown[]) {
      const i = args.findIndex((a) => typeof a === 'function');
      if (i >= 0) args[i] = wrapFn(args[i] as Fn);
      return orig.apply(this, args);
    }, orig);

  nodeTest.test = wrapTest(nodeTest.test);
  nodeTest.it = wrapTest(nodeTest.it);
  syncBuiltinESMExports();

  // Each test file runs in its own process: write this process's IDs on exit.
  const dir = process.env.SKIPPER_DISCOVERED_DIR;
  process.on('exit', () => {
    if (!dir || discovered.length === 0) return;
    const name = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`;
    fs.writeFileSync(path.join(dir, name), JSON.stringify(discovered));
  });
}
