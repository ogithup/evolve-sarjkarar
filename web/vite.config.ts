import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// `vite build --mode demo` makes the single-file demo (tools/build-demo.mjs puts it together): relative paths, everything
// in one script and one style sheet, and the in-browser server (src/demo) instead of the real API.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === 'demo' ? './' : '/',
  build: mode === 'demo' ? { outDir: 'dist-demo', emptyOutDir: true, assetsInlineLimit: 100000000, cssCodeSplit: false, modulePreload: false,
    chunkSizeWarningLimit: 100000, rollupOptions: { output: { inlineDynamicImports: true } } } : undefined,
  server: { host: '0.0.0.0', port: 5173 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
} as any));
