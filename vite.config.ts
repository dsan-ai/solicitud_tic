import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { computePlatformVersion } from './scripts/platformVersion';

const VIRTUAL_VERSION_ID = 'virtual:app-version';
const RESOLVED_VIRTUAL_VERSION_ID = '\0virtual:app-version';
const CONFIG_DIR = path.dirname(fileURLToPath(import.meta.url));

function dynamicAppVersionPlugin(rootDir: string): Plugin {
  const srcPrefix = `${path.join(rootDir, 'src')}${path.sep}`;
  const indexHtmlPath = path.join(rootDir, 'index.html');
  const pkgJsonPath = path.join(rootDir, 'package.json');

  return {
    name: 'solicitud-tic-dynamic-version',
    resolveId(id) {
      if (id === VIRTUAL_VERSION_ID) {
        return RESOLVED_VIRTUAL_VERSION_ID;
      }
      return undefined;
    },
    load(id) {
      if (id !== RESOLVED_VIRTUAL_VERSION_ID) {
        return undefined;
      }
      const info = computePlatformVersion(rootDir);
      return [
        `export const APP_BASE_VERSION = ${JSON.stringify(info.baseVersion)};`,
        `export const APP_BUILD_HASH = ${JSON.stringify(info.buildHash)};`,
        `export const APP_BUILD_DATE = ${JSON.stringify(info.buildDate)};`,
        `export const APP_VERSION = ${JSON.stringify(info.fullVersion)};`,
      ].join('\n');
    },
    handleHotUpdate(ctx) {
      const normalized = path.normalize(ctx.file);
      const affectsVersion =
        normalized.startsWith(srcPrefix) ||
        normalized === indexHtmlPath ||
        normalized === pkgJsonPath;
      if (!affectsVersion) return;
      const versionMod = ctx.server.moduleGraph.getModuleById(RESOLVED_VIRTUAL_VERSION_ID);
      if (versionMod) {
        ctx.server.moduleGraph.invalidateModule(versionMod);
        return [...ctx.modules, versionMod];
      }
      return undefined;
    },
  };
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || './',
  plugins: [dynamicAppVersionPlugin(CONFIG_DIR)],
  build: {
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          excel: ['exceljs'],
          pdf: ['pdf-lib'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['tests/**/*.test.ts'],
  },
});
