import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The proxy sends /api and /storage requests from the React dev server
// (port 5173) to the Express server (port 4000), so the browser sees one
// address and you don't have to fight CORS while developing.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:4000',
      '/storage': 'http://localhost:4000',
    },
  },
});
