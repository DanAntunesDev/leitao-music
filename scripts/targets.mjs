// O que o esbuild gera (usado pelo build e pelo modo de desenvolvimento)
const common = { bundle: true, sourcemap: true, logLevel: 'info', target: 'es2022' };
const node = { ...common, platform: 'node', format: 'cjs' };
const browser = { ...common, platform: 'browser', format: 'iife' };

export const mainTargets = [
  { ...node, entryPoints: ['src/main/main.ts'], outfile: 'dist/main.js', external: ['electron', 'x11'] },
  { ...node, entryPoints: ['src/main/preload.ts'], outfile: 'dist/preload.js', external: ['electron'] },
];
export const rendererTargets = [
  { ...browser, entryPoints: ['src/renderer/renderer.ts'], outfile: 'dist/renderer.js' },
  { ...browser, entryPoints: ['src/renderer/setup.ts'], outfile: 'dist/setup.js' },
  { ...browser, entryPoints: ['src/renderer/settings.ts'], outfile: 'dist/settings.js' },
];
export const staticFiles = ['index.html', 'style.css', 'setup.html', 'settings.html', 'settings.css'];
