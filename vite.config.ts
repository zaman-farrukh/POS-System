import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import electron from 'vite-plugin-electron/simple';

/**
 * Vite + Electron configuration.
 * - Renderer bundles from src/ using React + Tailwind CSS.
 * - Electron main & preload compile to dist-electron/ as CommonJS so native
 *   modules like `better-sqlite3` and sandboxed `contextBridge` load cleanly.
 */
export default defineConfig({
  base: './',
  plugins: [
    react(),
    electron({
      main: {
        entry: 'electron/main.ts',
        vite: {
          build: {
            outDir: 'dist-electron',
            // Vite 8 uses Rolldown; use rolldownOptions (not rollupOptions) so vite-plugin-electron preserves externals
            rolldownOptions: {
              external: ['electron', 'better-sqlite3'],
            },
          },
        },
      },
      preload: {
        input: path.join(__dirname, 'electron/preload.ts'),
        vite: {
          build: {
            outDir: 'dist-electron',
            rolldownOptions: {
              external: ['electron'],
              output: {
                format: 'cjs',
                entryFileNames: 'preload.js',
              },
            },
          },
        },
      },
      renderer: {},
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
