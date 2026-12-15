import { defineConfig } from 'tsup';

export default defineConfig([
  {
    entry: ['src/index.ts'],
    format: ['cjs', 'esm'],
    dts: true,
    sourcemap: true,
    clean: true,
  },
  {
    // Side-effect files loaded by Node (--require) or run as a bin: CommonJS, no DTS.
    entry: ['src/register.ts', 'src/cli.ts'],
    format: ['cjs'],
    dts: false,
    sourcemap: true,
  },
]);
