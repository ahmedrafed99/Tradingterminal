import { defineConfig } from 'vitest/config';

export default defineConfig({
  // A lowercase drive letter (c:\…) makes vitest load itself twice and find no tests on Windows
  root: __dirname.replace(/^[a-z]:/, (drive) => drive.toUpperCase()),
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
