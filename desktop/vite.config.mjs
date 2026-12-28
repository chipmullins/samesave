// Builds the window's React UI into dist/renderer, which Electron loads from disk.
// base: './' makes asset links relative, so they work from a file on disk.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'url';

const root = fileURLToPath(new URL('./src/renderer', import.meta.url));

export default defineConfig({
  root,
  base: './',
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL('./dist/renderer', import.meta.url)),
    emptyOutDir: true,
    assetsInlineLimit: 0, // keep fonts as files: the page's security policy blocks inlined ones
  },
});
