import { defineConfig } from 'vitest/config';
export default defineConfig({test:{include:['tests/**/*.test.ts','tests/**/*.test.tsx','architecture/tests/**/*.test.ts'],exclude:['tests/electron/**'],environment:'node'}});
