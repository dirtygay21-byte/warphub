import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';

export default defineConfig({
  build: {
    rolldownOptions: { input: { main: path.resolve(__dirname, 'index.html'), offline: path.resolve(__dirname, 'offline/index.html') } },
  },
  plugins: [
    {
      name: 'offline-shell',
      apply: 'build',
      writeBundle(options, bundle) {
        const dir = options.dir ?? 'dist';
        const html = readFileSync(path.join(dir, 'offline/index.html'), 'utf8');
        const files = [
          '/offline/index.html',
          ...Array.from(html.matchAll(/(?:src|href)="(\/[^"]+)"/g), (m) => m[1]),
          '/offline/icon-512.png',
        ];
        // Follow the offline entry and its lazy chunks (including the rules FAQ).
        const resources = new Set(files);
        const visited = new Set<string>();
        function include(name: string) {
          if (visited.has(name)) return;
          visited.add(name);
          const part = bundle[name];
          if (!part || part.type !== 'chunk') return;
          resources.add('/' + name);
          for (const sub of [...part.imports, ...part.dynamicImports]) include(sub);
          const meta = (part as { viteMetadata?: { importedCss: Set<string>; importedAssets: Set<string> } }).viteMetadata;
          for (const asset of [...(meta?.importedCss ?? []), ...(meta?.importedAssets ?? [])]) resources.add('/' + asset);
        }
        for (const file of files) include(file.slice(1));
        for (const file of readdirSync(path.join(dir, 'roster-maps'), { recursive: true, encoding: 'utf8' })) {
          if (/\.(png|webp|jpe?g|svg)$/i.test(file)) resources.add('/roster-maps/' + file.replaceAll('\\', '/'));
        }
        // Vite emits font files referenced by CSS separately from the JS dependency graph.
        for (const asset of Object.keys(bundle)) {
          if (/^assets\/(inter-tight|oswald)-.*\.woff2$/.test(asset)) resources.add('/' + asset);
        }
        const manifest: Record<string, string> = {};
        const worker = readFileSync(path.resolve(__dirname, 'offline/sw.js'), 'utf8');
        const hash = createHash('sha256').update(worker);
        for (const file of resources)
          manifest[file] = createHash('sha256')
            .update(readFileSync(path.join(dir, file)))
            .digest('hex');
        hash.update(JSON.stringify(manifest));
        writeFileSync(
          path.join(dir, 'offline/sw.js'),
          worker.replace('__PRECACHE__', JSON.stringify(manifest)).replace('__VERSION__', JSON.stringify(hash.digest('hex').slice(0, 16))),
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
