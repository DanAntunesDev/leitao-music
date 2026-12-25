import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { Anchor, Backdrop, Player } from './shared';
import { SHORTCUTS, ShortcutId } from './shortcuts';

export interface Config {
  clientId: string;
  anchor: Anchor;
  displayId: number | null;   // null = monitor onde está o cursor
  shortcut: string;           // atalho global (formato Electron Accelerator)
  hoverEdge: boolean;         // abrir encostando o mouse na borda
  hoverDelayMs: number;
  background: 'panel' | 'matrix' | 'transparent'; // panel = só a área do app (padrão)
  scale: number;              // 0.7 – 1.5
  peek: 'full' | 'minimal' | 'off'; // aparecer sozinho quando a música muda
  peekMs: number;
  showQueue: boolean;         // aba "Tocando agora" com a fila (e usada quando aparece sozinho)
  showTabs: boolean;          // abas clicáveis: Tocando agora · Recentes · Álbuns · Playlists
  players: Player[];          // players cadastrados; com mais de um, o app pergunta onde tocar
  lastPlayer: Player;         // último escolhido (vem primeiro nos botões)
  lastDeviceId: string | null; // último dispositivo do Spotify que tocou
  youtubeKey: string;         // chave da YouTube Data API, criptografada quando o SO permite
  shortcutsOff: ShortcutId[]; // atalhos desligados nas configurações
  backdrop: Backdrop;         // estilo do fundo
  blur: number;               // desfoque do fundo: 0 (nítido) a 30
  gnomeBlur: boolean;         // GNOME em Wayland: instala a extensão do fundo borrado
  v: number;                  // versão do formato (migrações)
}

const defaults: Config = {
  clientId: '',
  anchor: 'left-center',
  displayId: null,
  shortcut: 'CommandOrControl+Alt+M',
  hoverEdge: true,
  hoverDelayMs: 300,
  background: 'panel',
  scale: 1,
  peek: 'full',
  peekMs: 5000,
  showQueue: true,
  showTabs: true,
  players: ['spotify'],
  lastPlayer: 'spotify',
  lastDeviceId: null,
  youtubeKey: '',
  shortcutsOff: [],
  backdrop: 'soft',
  blur: 13,
  gnomeBlur: true,
  v: 2,
};

export const configPath = () => path.join(app.getPath('userData'), 'config.json');

export function loadConfig(): Config {
  let cfg: Config;
  try {
    cfg = { ...defaults, ...JSON.parse(fs.readFileSync(configPath(), 'utf8')) };
  } catch {
    cfg = { ...defaults };
  }
  if (!/^(left|right)-(top|center|bottom)$/.test(cfg.anchor)) cfg.anchor = defaults.anchor;
  if (!['panel', 'matrix', 'transparent'].includes(cfg.background)) cfg.background = defaults.background;
  cfg.players = (Array.isArray(cfg.players) ? cfg.players : []).filter((p) => p === 'spotify' || p === 'ytmusic');
  if (!cfg.players.length) cfg.players = ['spotify'];
  const ids = SHORTCUTS.map((x) => x.id);
  cfg.shortcutsOff = (Array.isArray(cfg.shortcutsOff) ? cfg.shortcutsOff : []).filter((id) => ids.includes(id));
  if (!['soft', 'tint', 'dots'].includes(cfg.backdrop)) cfg.backdrop = defaults.backdrop;
  cfg.blur = Math.min(30, Math.max(0, Number(cfg.blur) || 0));
  // v1 → v2: o padrão do fundo passou a ser "só no painel"
  if (!cfg.v || cfg.v < 2) {
    cfg.background = 'panel';
    cfg.v = 2;
    try { saveConfig(cfg); } catch { /* primeira execução sem pasta ainda */ }
  }
  if (process.env.SPOTIFY_CLIENT_ID) cfg.clientId = process.env.SPOTIFY_CLIENT_ID;
  return cfg;
}

export function saveConfig(cfg: Config) {
  fs.mkdirSync(path.dirname(configPath()), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2));
}
