import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface PlatformVersionInfo {
  readonly baseVersion: string;
  readonly buildHash: string;
  readonly buildDate: string;
  readonly fullVersion: string;
}

function collectFilesSorted(dirPath: string, rootDir: string, out: string[]): void {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const abs = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectFilesSorted(abs, rootDir, out);
    } else if (entry.isFile()) {
      out.push(path.relative(rootDir, abs).replace(/\\/g, '/'));
    }
  }
}

export function computePlatformVersion(rootDir: string): PlatformVersionInfo {
  const pkgPath = path.join(rootDir, 'package.json');
  let baseVersion = '1.0.0';
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: unknown };
    if (typeof pkg.version === 'string' && pkg.version.trim()) {
      baseVersion = pkg.version.trim();
    }
  } catch {
    baseVersion = '1.0.0';
  }

  const relFiles: string[] = [];
  if (fs.existsSync(path.join(rootDir, 'package.json'))) {
    relFiles.push('package.json');
  }
  if (fs.existsSync(path.join(rootDir, 'index.html'))) {
    relFiles.push('index.html');
  }
  collectFilesSorted(path.join(rootDir, 'src'), rootDir, relFiles);
  relFiles.sort((a, b) => a.localeCompare(b));

  const hash = createHash('sha256');
  for (const rel of relFiles) {
    const abs = path.join(rootDir, rel);
    hash.update(rel);
    hash.update('\0');
    hash.update(fs.readFileSync(abs));
  }

  const buildHash = hash.digest('hex').slice(0, 6);
  const buildDate = new Date().toISOString().slice(0, 10);
  return {
    baseVersion,
    buildHash,
    buildDate,
    fullVersion: `v${baseVersion}+${buildHash}`,
  };
}
