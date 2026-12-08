import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

export default defineConfig({
  define: { __VERSION__: JSON.stringify(version) },
  server: { port: 5180, strictPort: true },
  preview: { port: 4185, strictPort: true },
  build: {
    rollupOptions: {
      input: { main: resolve(__dirname, 'index.html'), how: resolve(__dirname, 'how.html') },
    },
  },
});
