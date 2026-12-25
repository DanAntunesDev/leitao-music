// npm run dev: deixa o app aberto e aplica as mudanças sozinho.
//   src/renderer → recarrega o painel · src/main → reinicia o app
import { context } from 'esbuild';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readlinkSync, watchFile } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { mainTargets, rendererTargets, staticFiles } from './targets.mjs';

const electron = createRequire(import.meta.url)('electron');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

/** Só roda um Leitão por vez: fecha o instalado (ou outro `npm run dev`) antes de abrir este. */
async function stopRunning() {
  if (process.platform === 'win32') {
    try { execFileSync('taskkill', ['/IM', 'leitao-music.exe', '/F'], { stdio: 'ignore' }); } catch { /* não estava aberto */ }
    return;
  }
  try {
    const config = process.env.XDG_CONFIG_HOME ?? path.join(os.homedir(), '.config');
    const pid = Number(readlinkSync(path.join(config, 'leitao-music', 'SingletonLock')).split('-').pop());
    if (!pid || !alive(pid) || !/leit(a|ã)o|electron/i.test(readFileSync(`/proc/${pid}/cmdline`, 'utf8'))) return;
    process.kill(pid, 'SIGTERM');
    for (let i = 0; i < 30 && alive(pid); i++) await sleep(100);
  } catch { /* não estava aberto */ }
}

let app = null;
let restarting = false;

function start() {
  app = spawn(electron, [...process.argv.slice(2), '.'], { stdio: ['inherit', 'inherit', 'inherit', 'ipc'], env: { ...process.env, LEITAO_DEV: '1' } });
  app.on('exit', (code) => {
    if (restarting) { restarting = false; start(); } else process.exit(code ?? 0); // "Sair" na bandeja encerra o dev
  });
}

let ready = false; // a primeira passada do watch não conta como mudança
let pending = null;
let timer = null;
/** Junta mudanças próximas; reiniciar vale mais que recarregar. */
function apply(kind) {
  if (!app || !ready) return;
  pending = pending === 'restart' ? pending : kind;
  clearTimeout(timer);
  timer = setTimeout(() => {
    console.log(pending === 'restart' ? '[dev] reiniciando o app' : '[dev] recarregando o painel');
    if (pending === 'restart') { restarting = true; app.kill(); } else if (app.connected) app.send('reload');
    pending = null;
  }, 250);
}

const watched = (kind) => (t) => context({
  ...t,
  logLevel: 'warning',
  plugins: [{ name: 'dev', setup: (b) => b.onEnd((r) => { if (!r.errors.length) apply(kind); }) }],
});

mkdirSync('dist', { recursive: true });
for (const f of staticFiles) {
  cpSync(`src/renderer/${f}`, `dist/${f}`);
  watchFile(`src/renderer/${f}`, { interval: 400 }, () => { cpSync(`src/renderer/${f}`, `dist/${f}`); apply('reload'); });
}
const contexts = await Promise.all([...mainTargets.map(watched('restart')), ...rendererTargets.map(watched('reload'))]);
await Promise.all(contexts.map((c) => c.rebuild()));
await stopRunning();
start();
await Promise.all(contexts.map((c) => c.watch()));
await sleep(600);
ready = true;
console.log('[dev] pronto: é só editar em src/ que o app atualiza sozinho');
