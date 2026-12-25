import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { mainTargets, rendererTargets, staticFiles } from './targets.mjs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist', { recursive: true });
await Promise.all([...mainTargets, ...rendererTargets].map((t) => build(t)));
for (const f of staticFiles) cpSync(`src/renderer/${f}`, `dist/${f}`);
