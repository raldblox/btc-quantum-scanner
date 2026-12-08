import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5180, strictPort: true },
  preview: { port: 4185, strictPort: true },
  build: {
    rollupOptions: {
      input: { main: resolve(__dirname, 'index.html'), how: resolve(__dirname, 'how.html') },
    },
  },
});
