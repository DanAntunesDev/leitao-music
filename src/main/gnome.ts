import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/**
 * Ponte com a extensão do GNOME (assets/gnome-extension). No Wayland é ela que
 * entrega a miniatura do que está atrás do painel, sem piscar a tela.
 */
const UUID = 'leitao-music@whoami.dev';
const dir = path.join(os.homedir(), '.local', 'share', 'gnome-shell', 'extensions', UUID);

// o Electron troca XDG_CURRENT_DESKTOP e guarda o valor real em ORIGINAL_XDG_CURRENT_DESKTOP
const desktop = process.env.ORIGINAL_XDG_CURRENT_DESKTOP ?? process.env.XDG_CURRENT_DESKTOP ?? '';

export const isGnomeWayland = process.platform === 'linux'
  && process.env.XDG_SESSION_TYPE === 'wayland'
  && /gnome/i.test(desktop);

const run = (cmd: string, args: string[], timeout = 2000) => new Promise<string>((resolve, reject) => {
  execFile(cmd, args, { timeout, maxBuffer: 4 << 20 }, (err, out) => (err ? reject(err) : resolve(out)));
});

/** Estado da extensão segundo o GNOME, pro log. */
export async function describeGnome(): Promise<string> {
  const [version, started, info, errors] = await Promise.all([
    run('gnome-shell', ['--version']).catch((e) => e.message),
    run('ps', ['-o', 'lstart=', '-C', 'gnome-shell']).catch((e) => e.message),
    run('gnome-extensions', ['info', UUID]).catch((e) => e.message),
    run('gdbus', ['call', '--session', '--dest', 'org.gnome.Shell', '--object-path', '/org/gnome/Shell',
      '--method', 'org.gnome.Shell.Extensions.GetExtensionErrors', UUID]).catch((e) => e.message),
  ]);
  return `${version.trim()} · desde ${started.trim()} · ${info.trim().replace(/\s*\n\s*/g, ' · ')} · erros: ${errors.trim()}`;
}

export const extensionInstalled = () => fs.existsSync(path.join(dir, 'extension.js'));

function copyFiles(source: string) {
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['metadata.json', 'extension.js']) {
    const next = fs.readFileSync(path.join(source, f));
    const file = path.join(dir, f);
    // igual: não toca no arquivo (o GNOME pode estar lendo agora, no começo da sessão)
    if (fs.existsSync(file) && fs.readFileSync(file).equals(next)) continue;
    fs.writeFileSync(file, next);
  }
}

async function setEnabled(on: boolean) {
  const cur = await run('gsettings', ['get', 'org.gnome.shell', 'enabled-extensions']);
  const before = [...cur.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  if (before.includes(UUID) === on) return;
  const list = before.filter((id) => id !== UUID);
  if (on) list.push(UUID);
  await run('gsettings', ['set', 'org.gnome.shell', 'enabled-extensions', list.length ? `[${list.map((id) => `'${id}'`).join(', ')}]` : '@as []']);
}

export async function installExtension(source: string) {
  copyFiles(source);
  await setEnabled(true);
}

export async function removeExtension() {
  await setEnabled(false);
  fs.rmSync(dir, { recursive: true, force: true });
}

const KEYS = 'org.gnome.settings-daemon.plugins.media-keys';
type GlobalShortcut = 'toggle' | 'settings';
const keyPath = (id: GlobalShortcut) => `/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/leitao-music${id === 'toggle' ? '' : `-${id}`}/`;

/** Cria (ou atualiza) um atalho personalizado do GNOME. */
export async function setShortcut(id: GlobalShortcut, accelerator: string, command: string) {
  const mods: Record<string, string> = {
    commandorcontrol: '<Control>', cmdorctrl: '<Control>', control: '<Control>', ctrl: '<Control>',
    alt: '<Alt>', option: '<Alt>', shift: '<Shift>', super: '<Super>', meta: '<Super>',
  };
  const binding = accelerator.split('+').map((k) => mods[k.toLowerCase()] ?? (k === ',' ? 'comma' : k.length === 1 ? k.toLowerCase() : k)).join('');
  const target = keyPath(id);
  const cur = await run('gsettings', ['get', KEYS, 'custom-keybindings']);
  const list = [...cur.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  const quote = (v: string) => `'${v.replace(/[\\']/g, '\\$&')}'`;
  for (const [key, value] of [['name', id === 'toggle' ? 'Leitão Music' : 'Leitão Music: configurações'], ['command', command], ['binding', binding]]) {
    await run('gsettings', ['set', `${KEYS}.custom-keybinding:${target}`, key, quote(value)]);
  }
  if (!list.includes(target)) {
    await run('gsettings', ['set', KEYS, 'custom-keybindings', `[${[...list, target].map(quote).join(', ')}]`]);
  }
}

export async function gnomeBackdrop(r: { x: number; y: number; width: number; height: number }): Promise<string> {
  const out = await run('gdbus', [
    'call', '--session', '--dest', 'org.gnome.Shell', '--object-path', '/dev/whoami/LeitaoMusic',
    '--method', 'dev.whoami.LeitaoMusic.Backdrop', '--', ...[r.x, r.y, r.width, r.height].map((n) => String(Math.round(n))),
  ], 1200);
  const b64 = /'([A-Za-z0-9+/=]+)'/.exec(out)?.[1];
  if (!b64) throw new Error('resposta vazia');
  return `data:image/png;base64,${b64}`;
}

/** Tira um atalho do GNOME (desligado nas configurações). */
export async function removeShortcut(id: GlobalShortcut) {
  const target = keyPath(id);
  const cur = await run('gsettings', ['get', KEYS, 'custom-keybindings']);
  const list = [...cur.matchAll(/'([^']+)'/g)].map((m) => m[1]);
  if (!list.includes(target)) return;
  const rest = list.filter((p) => p !== target);
  await run('gsettings', ['set', KEYS, 'custom-keybindings', rest.length ? `[${rest.map((p) => `'${p}'`).join(', ')}]` : '@as []']);
}
