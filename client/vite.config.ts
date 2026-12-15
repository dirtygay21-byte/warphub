import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';

export default defineConfig({
  build: { rolldownOptions: { input: { main: path.resolve(__dirname, 'index.html'), offline: path.resolve(__dirname, 'offline/index.html') } } },
  plugins: [
    {
      name: 'offline-shell',
      apply: 'build',
      writeBundle(options) {
        const dir = options.dir ?? 'dist';
        const html = readFileSync(path.join(dir, 'offline/index.html'), 'utf8');
        const files = ['/offline/index.html', ...Array.from(html.matchAll(/(?:src|href)="(\/[^"]+)"/g), (m) => m[1]), '/offline/icon-512.png'];
        const worker = readFileSync(path.resolve(__dirname, 'offline/sw.js'), 'utf8');
        const hash = createHash('sha256').update(worker);
        for (const file of files) hash.update(readFileSync(path.join(dir, file)));
        writeFileSync(
          path.join(dir, 'offline/sw.js'),
          worker.replace('__PRECACHE__', JSON.stringify(files)).replace('__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 16))),
        );
      },
    },
    react(),
    babel({ presets: [reactCompilerPreset()] }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
