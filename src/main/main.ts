import {
  app, BrowserWindow, desktopCapturer, Display, globalShortcut, ipcMain, Menu, nativeImage, Notification, safeStorage, screen, shell, Tray,
} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Config, configPath, loadConfig, saveConfig } from './config';
import type { Anchor, AuthState, Backdrop, Control, LibraryItem, Liked, NowPlaying, OpenPayload, Player, PlayRequest, PlayResult, Settings, SettingsPatch, Side, VPos } from './shared';
import { SETTINGS_SHORTCUT, ShortcutId } from './shortcuts';
import { REDIRECT_URI, Spotify, SpotifyError } from './spotify';
import { initCursor, queryCursor } from './cursor';
import { describeGnome, extensionInstalled, gnomeBackdrop, installExtension, isGnomeWayland, removeExtension, removeShortcut, setShortcut } from './gnome';
import { openInYtMusic } from './ytmusic';

// ---------------------------------------------------------------------------
// Linux: transparência, always-on-top e posição absoluta só são confiáveis no
// X11. No Wayland roda via XWayland.
// ---------------------------------------------------------------------------
const isLinux = process.platform === 'linux';
const isWayland = isLinux && process.env.XDG_SESSION_TYPE === 'wayland';
if (isLinux) {
  app.commandLine.appendSwitch('ozone-platform', 'x11');
  app.commandLine.appendSwitch('enable-transparent-visuals');
}

// pasta de dados fixa e sem acento: ~/.config/leitao-music  |  %APPDATA%\\leitao-music
app.setPath('userData', path.join(app.getPath('appData'), 'leitao-music'));
if (!app.requestSingleInstanceLock()) app.quit();
if (process.platform === 'win32') app.setAppUserModelId('dev.whoami.leitaomusic');
if (isLinux) app.commandLine.appendSwitch('class', 'leitao-music'); // WM_CLASS = StartupWMClass do .desktop

// No X11 o WM_CLASS da janela vem do nome do app no momento da criação. O nome troca só
// durante a criação, para o dock achar o .desktop sem mudar o nome usado no resto do app.
function createWindow(options: Electron.BrowserWindowConstructorOptions) {
  if (!isLinux) return new BrowserWindow(options);
  const name = app.getName();
  app.setName('leitao-music');
  try {
    return new BrowserWindow(options);
  } finally {
    app.setName(name);
  }
}

// Log em arquivo (userData/leitao-music.log) — ajuda a depurar login e API
const logFile = () => path.join(app.getPath('userData'), 'leitao-music.log');
for (const level of ['log', 'info', 'warn', 'error'] as const) {
  const orig = console[level].bind(console);
  console[level] = (...args: unknown[]) => {
    orig(...args);
    try {
      const line = args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : typeof a === 'string' ? a : JSON.stringify(a))).join(' ');
      fs.appendFileSync(logFile(), `${new Date().toISOString()} [${level}] ${line}\n`);
    } catch { /* ignora */ }
  };
}

let cfg: Config;
let spotify: Spotify;
let win: BrowserWindow | null = null;
let setupWin: BrowserWindow | null = null;
let settingsWin: BrowserWindow | null = null;
let setupFor: Player = 'spotify';
let tray: Tray | null = null;

let isOpen = false;     // aberto pelo usuário (interativo, com foco)
let peeking = false;    // aberto sozinho pela troca de música (sem foco, click-through)
let peekTimer: NodeJS.Timeout | null = null;
let lastTrackId: string | null | undefined; // undefined = ainda não consultou
let lastNp: NowPlaying | null = null;
const history: LibraryItem[] = []; // faixas que tocaram nesta sessão (mais recente primeiro)
let opening = false;
let pollTimer: NodeJS.Timeout | null = null;
let libraryCache: { at: number; items: LibraryItem[] } | null = null;

const dist = (f: string) => path.join(__dirname, f);
// assets ficam fora do .asar (asarUnpack) pra notificação/bandeja conseguirem ler o arquivo
const assets = (f: string) => path.join(app.getAppPath().replace('app.asar', 'app.asar.unpacked'), 'assets', f);

// ---------------------------------------------------------------------------
// Janela do overlay (tela cheia, transparente, escondida quando fechada)
// ---------------------------------------------------------------------------
const closeIfLeft = () => setTimeout(() => {
  if (isOpen && !opening && !win?.isFocused() && !settingsWin?.isFocused()) close();
}, 60);

function createOverlay() {
  win = createWindow({
    width: 800,
    height: 600,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: dist('preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadFile(dist('index.html'));
  // com as configurações em foco o painel fica aberto, pra ver as mudanças na hora
  win.on('blur', closeIfLeft);
  win.on('closed', () => (win = null));
}

async function targetDisplay(): Promise<{ d: Display; cursor: { x: number; y: number } }> {
  const cursor = await queryCursor();
  if (cfg.displayId != null) {
    const d = screen.getAllDisplays().find((x) => x.id === cfg.displayId);
    if (d) return { d, cursor };
  }
  return { d: screen.getDisplayNearestPoint(cursor), cursor };
}

function authState(): AuthState {
  if (!cfg.clientId) return 'no-client-id';
  return spotify.isLoggedIn ? 'ok' : 'logged-out';
}

// ---------------------------------------------------------------------------
// Geometria: tela toda (matrix/transparent) ou só o painel (panel)
// A escala U precisa bater com measure() no renderer.
// ---------------------------------------------------------------------------
type Rect = { x: number; y: number; width: number; height: number };

interface Bounds {
  rect: Rect;          // a janela
  content: Rect;       // onde o painel fica (abas, capas, nomes)
  panel: boolean;
}

function overlayBounds(d: Display): Bounds {
  if (cfg.background !== 'panel') return { rect: d.bounds, content: d.bounds, panel: false };
  const wa = d.workArea;
  const U = cfg.scale * Math.min(1.6, Math.max(0.7, d.size.height / 1080));
  const width = Math.min(wa.width - 24, Math.round(900 * U));
  const height = Math.min(wa.height - 24, Math.round(780 * U));
  const [side, vpos] = cfg.anchor.split('-') as [Side, VPos];
  const gap = 12;
  const x = side === 'left' ? wa.x + gap : wa.x + wa.width - width - gap;
  const y = vpos === 'top' ? wa.y + gap
    : vpos === 'bottom' ? wa.y + wa.height - height - gap
    : wa.y + Math.round((wa.height - height) / 2);
  const content = { x, y, width, height };
  if (!cfg.blur) return { rect: content, content, panel: true };
  // uma folga em volta do painel, só pro desfoque sumir aos poucos
  const pad = Math.round(110 * U);
  const left = Math.max(wa.x, x - pad);
  const top = Math.max(wa.y, y - pad);
  const rect = {
    x: left,
    y: top,
    width: Math.min(wa.x + wa.width, x + width + pad) - left,
    height: Math.min(wa.y + wa.height, y + height + pad) - top,
  };
  return { rect, content, panel: true };
}

/** Print do que está atrás (em 1/`div` da resolução — o efeito borra/pixeliza mesmo), recortado em `rect`. */
async function captureBackground(d: Display, rect: Rect, div = 4): Promise<string | null> {
  try {
    const all = screen.getAllDisplays();
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: Math.round(d.size.width / div), height: Math.round(d.size.height / div) },
    });
    let img: Electron.NativeImage | null = null;
    let origin = { x: d.bounds.x, y: d.bounds.y };
    let span = d.bounds.width;

    const own = sources.find((s) => s.display_id === String(d.id));
    if (own) img = own.thumbnail;
    else if (sources.length && all.length === 1) img = sources[0].thumbnail;
    else if (sources.length) {
      // Linux/X11 às vezes devolve um único "tela inteira" cobrindo todos os monitores
      const minX = Math.min(...all.map((x) => x.bounds.x));
      const minY = Math.min(...all.map((x) => x.bounds.y));
      const maxX = Math.max(...all.map((x) => x.bounds.x + x.bounds.width));
      const maxY = Math.max(...all.map((x) => x.bounds.y + x.bounds.height));
      const full = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: Math.round((maxX - minX) / div), height: Math.round((maxY - minY) / div) },
      });
      img = full[0]?.thumbnail ?? null;
      origin = { x: minX, y: minY };
      span = maxX - minX;
    }
    if (!img || img.isEmpty()) return null;

    const k = img.getSize().width / span;
    return img.crop({
      x: Math.round((rect.x - origin.x) * k),
      y: Math.round((rect.y - origin.y) * k),
      width: Math.max(1, Math.round(rect.width * k)),
      height: Math.max(1, Math.round(rect.height * k)),
    }).toDataURL();
  } catch (e) {
    console.error('[capture]', e);
  }
  return null;
}

/**
 * Miniatura pro fundo borrado atrás da capa e do nome. No Wayland a captura do
 * Electron abriria um pedido de permissão a cada vez: lá só vale a extensão do
 * GNOME, e sem ela o painel fica só transparente.
 */
let blurState: 'unknown' | 'ok' | 'failed' = 'unknown';
async function captureBlur(d: Display, rect: Rect): Promise<string | null> {
  if (cfg.background === 'matrix' || !cfg.blur) return null;
  if (!isWayland) return captureBackground(d, rect, 8);
  if (!isGnomeWayland || !extensionInstalled()) return null;
  try {
    const k = d.scaleFactor;
    const shot = await gnomeBackdrop({ x: rect.x * k, y: rect.y * k, width: rect.width * k, height: rect.height * k });
    if (blurState !== 'ok') console.info('[blur] ok');
    blurState = 'ok';
    return shot;
  } catch (e) {
    if (blurState !== 'failed') {
      console.warn('[blur] extensão do GNOME não respondeu:', (e as Error).message.split('\n')[1] ?? '');
      describeGnome().then((info) => console.info('[gnome]', info));
      setTimeout(() => { if (isOpen) toast('O desfoque ativa depois de sair da sessão e entrar de novo'); }, 900);
    }
    blurState = 'failed';
    return null;
  }
}

/**
 * Mostra a janela em `rect`. No Linux (mutter/GNOME) e no Windows com escalas
 * diferentes por monitor, mover uma janela ESCONDIDA pode ser ignorado e ela
 * reaparece no monitor anterior: por isso reaplica a posição depois de mostrar
 * e confere de novo.
 */
async function showAt(rect: Rect, interactive: boolean) {
  if (!win) return;
  const same = (b: Rect) => b.x === rect.x && b.y === rect.y && b.width === rect.width && b.height === rect.height;
  win.setBounds(rect);
  if (interactive) {
    win.show();
    win.focus();
  } else {
    win.showInactive();
  }
  win.setBounds(rect);
  win.moveTop();
  settingsWin?.moveTop();
  for (const delay of [30, 120]) {
    await new Promise((r) => setTimeout(r, delay));
    if (!win || same(win.getBounds())) return;
    console.warn('[place] posição corrigida', JSON.stringify(win.getBounds()), '→', JSON.stringify(rect));
    win.setBounds(rect);
  }
}

function makePayload(d: Display, { rect, content, panel }: Bounds, bg: string | null, blur: string | null, peek?: 'full' | 'minimal'): OpenPayload {
  const [side, vpos] = cfg.anchor.split('-') as [Side, VPos];
  return {
    side, vpos, scale: cfg.scale, bg, blur, auth: authState(), panel, screenH: d.size.height, peek,
    showQueue: cfg.showQueue, showTabs: cfg.showTabs, backdrop: cfg.backdrop, blurAmount: cfg.blur,
    box: panel ? { ...content, x: content.x - rect.x, y: content.y - rect.y } : null,
    shortcutsOff: cfg.shortcutsOff,
  };
}

/** O que define a captura do fundo: a área e a configuração que a produz. */
const shotKey = (rect: Rect) => JSON.stringify([rect, cfg.background, cfg.gnomeBlur]);
let shownShot = '';

async function open(focus = true, keepShot = false) {
  if (!win || isOpen || opening) return;
  opening = true;
  const reuse = peeking || keepShot;
  if (liked && !keepShot) liked = null;
  endPeekTimer();
  peeking = false;
  try {
    const { d, cursor } = await targetDisplay();
    const bounds = overlayBounds(d);
    const { rect } = bounds;
    console.info(`[open] monitor ${d.id} (${d.bounds.x},${d.bounds.y} ${d.bounds.width}x${d.bounds.height}) cursor=${JSON.stringify(cursor)}`);
    // se estava no modo peek, o print atual já tem o overlay por cima: reaproveita o fundo
    const bg = cfg.background === 'matrix'
      ? (reuse ? 'keep' : await captureBackground(d, rect))
      : null;
    const blur = reuse ? 'keep' : await captureBlur(d, rect);
    const payload = makePayload(d, bounds, bg, blur);
    shownShot = shotKey(rect);

    win.setIgnoreMouseEvents(false);
    win.setFocusable(true);
    win.setBounds(rect);
    win.webContents.send('open', payload);
    await new Promise((r) => setTimeout(r, 40)); // deixa o renderer pintar o 1º quadro
    isOpen = true;
    settingsWin?.setAlwaysOnTop(true, 'screen-saver');
    await showAt(rect, focus);
    if (focus) setTimeout(() => {
      if (isOpen && !win?.isFocused() && !settingsWin?.isFocused()) console.warn('[open] o painel abriu sem o teclado');
    }, 400);
    schedulePoll(0);
  } finally {
    opening = false;
  }
}

function close() {
  if (!isOpen && !peeking) return;
  isOpen = false;
  peeking = false;
  endPeekTimer();
  settingsWin?.setAlwaysOnTop(false);
  win?.webContents.send('close'); // renderer anima e responde com 'closed'
  schedulePoll(2500);
}

function endPeekTimer() {
  if (peekTimer) clearTimeout(peekTimer);
  peekTimer = null;
}

// ---------------------------------------------------------------------------
// Modo escuta: a música mudou → aparece sozinho, anima e some
// ---------------------------------------------------------------------------
async function peek(np: NowPlaying) {
  if (!win || cfg.peek === 'off' || opening) return;
  if (isOpen) return; // aberto pelo usuário: o renderer já anima a troca

  const style = cfg.peek;
  let payload: OpenPayload | null = null;
  let rect: Rect | null = null;
  if (!peeking) {
    const { d } = await targetDisplay();
    const ob = overlayBounds(d);
    rect = ob.rect;
    const bg = style === 'full' && cfg.background === 'matrix' ? await captureBackground(d, rect) : null;
    payload = makePayload(d, ob, bg, await captureBlur(d, rect), style);
    win.setBounds(rect);
    win.setIgnoreMouseEvents(true);   // cliques passam pra janela de trás
    win.setFocusable(false);          // não rouba o foco de quem está digitando
  }
  win.webContents.send('peek', { open: payload, np });
  if (!peeking && rect) {
    peeking = true;
    await new Promise((r) => setTimeout(r, 40));
    await showAt(rect, false);
  }
  endPeekTimer();
  peekTimer = setTimeout(() => { if (peeking) close(); }, cfg.peekMs);
}

const toggle = () => (isOpen ? close() : open());

// ---------------------------------------------------------------------------
// Hover na borda: encostar o mouse no canto escolhido abre o overlay
// ---------------------------------------------------------------------------
let edgeSince = 0;
let edgeBusy = false;
setInterval(async () => {
  if (!cfg?.hoverEdge || !win || isOpen || opening || edgeBusy) return; // durante o peek o hover promove pra interativo
  edgeBusy = true;
  const p = await queryCursor().finally(() => (edgeBusy = false));
  const d = cfg.displayId != null
    ? screen.getAllDisplays().find((x) => x.id === cfg.displayId) ?? screen.getPrimaryDisplay()
    : screen.getDisplayNearestPoint(p);
  const b = d.bounds;
  const [side, vpos] = cfg.anchor.split('-') as [Side, VPos];
  const band = Math.round(b.height * 0.3);
  const top = vpos === 'top' ? b.y : vpos === 'bottom' ? b.y + b.height - band : b.y + Math.round((b.height - band) / 2);
  const onEdge = side === 'left' ? p.x <= b.x + 1 : p.x >= b.x + b.width - 2;
  const inBand = p.y >= top && p.y < top + band;

  if (onEdge && inBand) {
    edgeSince ||= Date.now();
    if (Date.now() - edgeSince >= cfg.hoverDelayMs) {
      edgeSince = 0;
      open();
    }
  } else {
    edgeSince = 0;
  }
}, 50);

// ---------------------------------------------------------------------------
// Spotify: escuta contínua do "tocando agora"
//   aberto: 1 s · fechado e tocando: 2,5 s · nada tocando: 6 s
// ---------------------------------------------------------------------------
let idleSince = 0;

function schedulePoll(ms: number) {
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = setTimeout(poll, ms);
}

async function poll() {
  if (authState() !== 'ok') return schedulePoll(5000);
  try {
    const np = await spotify.nowPlaying();
    win?.webContents.send('now-playing', np);
    if (np) checkLike(np.uri);
    if (spotify.lastDeviceId !== cfg.lastDeviceId) {
      cfg.lastDeviceId = spotify.lastDeviceId;
      saveConfig(cfg);
    }

    const id = np?.id ?? null;
    if (lastNp && id && lastNp.id !== id) {
      // a faixa anterior vai pro topo do histórico local (a fila mostra "pra cima")
      history.unshift({
        id: lastNp.uri, uri: lastNp.uri, kind: 'track', name: lastNp.title, subtitle: lastNp.artist,
        cover: lastNp.cover, section: 'queue', offset: -1, contextUri: lastNp.contextUri,
        album: lastNp.albumUri?.startsWith('spotify:album:') ? { uri: lastNp.albumUri, name: lastNp.album } : null,
      });
      history.splice(20);
    }
    if (np) lastNp = np;
    if (lastTrackId !== undefined && id && id !== lastTrackId) {
      console.info(`[listen] nova faixa: ${np!.title} — ${np!.artist}`);
      libraryCache = null; // "tocando agora"/recentes mudaram
      peek(np!);
    }
    lastTrackId = id;

    if (np?.isPlaying) idleSince = 0;
    else idleSince ||= Date.now();
    schedulePoll(isOpen || peeking ? 1000 : idleSince && Date.now() - idleSince > 60_000 ? 6000 : 2500);
  } catch (e) {
    if (e instanceof SpotifyError && e.status === 429) return schedulePoll(Math.max(e.retryAfterMs, 5000));
    console.error('[poll]', (e as Error).message);
    if (!spotify.isLoggedIn) buildTray();
    schedulePoll(8000);
  }
}

// ---------------------------------------------------------------------------
// Curtir a música que está tocando
// ---------------------------------------------------------------------------
let liked: Liked | null = null;
const likeable = (uri: string) => /^spotify:(track|episode):/.test(uri); // arquivo local não dá

function setLiked(next: Liked) {
  liked = next;
  win?.webContents.send('liked', next);
}

/** Consulta uma vez por música e de novo a cada abertura (pode ter sido curtida no celular). */
async function checkLike(uri: string) {
  if (liked?.uri === uri || !likeable(uri)) return;
  setLiked({ uri, on: null });
  try {
    const on = await spotify.isLiked(uri);
    if (liked?.uri === uri && liked.on === null) setLiked({ uri, on });
  } catch (e) {
    console.warn('[like] consulta:', (e as Error).message);
  }
}

async function toggleLike() {
  if (authState() !== 'ok') return;
  if (!lastNp || lastTrackId !== lastNp.id) return toast('Nada tocando no Spotify agora');
  const { uri } = lastNp;
  if (!likeable(uri)) return toast('Essa não dá pra curtir pelo Spotify');
  if (!spotify.canLike) {
    // login feito antes de existir o curtir: pede a permissão e já curte na volta
    notify('Leitão Music', 'Autorize no navegador pra curtir músicas');
    if (!(await doLogin()) || !spotify.canLike) return;
    return saveLike(uri, true);
  }
  await saveLike(uri, !(liked?.uri === uri && liked.on));
}

async function saveLike(uri: string, on: boolean) {
  const before = liked?.uri === uri ? liked.on : null;
  setLiked({ uri, on }); // responde na hora; se falhar, volta
  try {
    await spotify.like(uri, on);
    console.info(`[like] ${on ? 'curtida' : 'descurtida'}`);
  } catch (e) {
    if (liked?.uri === uri) setLiked({ uri, on: before });
    handleError(e, 'like');
  }
}
ipcMain.on('toggle-like', () => toggleLike());

function toast(msg: string) {
  win?.webContents.send('toast', msg);
}

function handleError(e: unknown, ctx: string) {
  console.error(`[${ctx}]`, e);
  if (e instanceof SpotifyError) {
    if (e.status === 403) return toast('O Spotify recusou (precisa de Premium ou o app não tem acesso)');
    if (e.status === 404) return toast(ctx === 'play' ? 'O Spotify não abriu. Abra ele e tente de novo' : 'Nada tocando no Spotify agora');
    if (e.status === 429) return toast('Muitas requisições, aguarde um pouco');
  }
  toast('Falha ao falar com o Spotify');
}

async function runControl(action: Control) {
  try {
    switch (action) {
      case 'close': return close();
      case 'login': await doLogin(); return;
      case 'setup': close(); return openSetup();
      case 'settings': return openSettings();
      case 'next': await spotify.next(); break;
      case 'prev': await spotify.prev(); break;
      case 'toggle': {
        const np = await spotify.nowPlaying();
        await (np?.isPlaying ? spotify.pause() : spotify.play());
        break;
      }
    }
  } catch (e) {
    handleError(e, action);
  }
  schedulePoll(350);
}

// ---------------------------------------------------------------------------
// Tocar: usa o que já está ativo; senão, o player cadastrado (ou pergunta qual)
// ---------------------------------------------------------------------------
async function playRequest(req: PlayRequest): Promise<PlayResult> {
  const has = (p: Player) => cfg.players.includes(p);
  if (has('spotify') && req.player !== 'ytmusic' && await spotify.playActive(req.item, req.track)) return {};
  if (!req.player && cfg.players.length > 1) {
    return { choose: [...cfg.players].sort((a, b) => Number(b === cfg.lastPlayer) - Number(a === cfg.lastPlayer)) };
  }
  const player = req.player ?? cfg.players[0];
  if (cfg.lastPlayer !== player) {
    cfg.lastPlayer = player;
    saveConfig(cfg);
  }
  if (player === 'spotify') {
    await spotify.wakeAndPlay(req.item, req.track, async (uri) => {
      toast('Abrindo o Spotify…');
      await openSpotify(uri);
    });
    return {};
  }
  await openInYtMusic(await ytQuery(req), readYoutubeKey());
  close();
  return {};
}

/** Spotify instalado abre pelo protocolo; sem ele, vai pelo player da web. */
async function openSpotify(uri: string) {
  const [, type, id] = uri.split(':');
  const installed = !!app.getApplicationNameForProtocol('spotify:');
  console.info(`[play] abrindo o Spotify (${installed ? 'app' : 'web'})`);
  await shell.openExternal(installed ? uri : `https://open.spotify.com/${type}/${id}`);
}

/** Texto da busca. Álbum e playlist começam pela primeira faixa. */
async function ytQuery({ item, track }: PlayRequest): Promise<string> {
  if (item.kind === 'track') return `${item.name} ${item.subtitle}`;
  const t = track ?? (await spotify.tracks(item).catch(() => []))[0];
  return t ? `${t.name} ${t.artists}` : item.name;
}

function readYoutubeKey(): string {
  if (!cfg.youtubeKey.startsWith('enc:')) return cfg.youtubeKey;
  try { return safeStorage.decryptString(Buffer.from(cfg.youtubeKey.slice(4), 'base64')); } catch { return ''; }
}

function notify(title: string, body: string) {
  if (Notification.isSupported()) new Notification({ title, body, icon: assets('icon.png'), silent: true }).show();
}

/** Devolve true se o login deu certo. */
async function doLogin(): Promise<boolean> {
  if (!cfg.clientId) { openSetup(); return false; }
  close();
  try {
    await spotify.login();
    libraryCache = null;
    lastTrackId = undefined;
    console.info('[login] ok');
    notify('Leitão Music', 'Spotify conectado ✔');
    buildTray();
    schedulePoll(0);
    open();
    return true;
  } catch (e) {
    console.error('[login] falhou:', e);
    notify('Leitão Music — falha no login', (e as Error).message.slice(0, 180));
    buildTray();
    return false;
  }
}

// ---------------------------------------------------------------------------
// Configuração do Client ID
// ---------------------------------------------------------------------------
function openSetup(player: Player = 'spotify') {
  if (setupWin) {
    if (setupFor === player) return setupWin.focus();
    setupWin.destroy();
  }
  setupFor = player;
  setupWin = createWindow({
    width: 520,
    height: 500,
    resizable: false,
    title: `Leitão Music — configurar ${player === 'spotify' ? 'Spotify' : 'YouTube Music'}`,
    autoHideMenuBar: true,
    backgroundColor: '#121214',
    icon: assets('icon.png'),
    webPreferences: { preload: dist('preload.js'), contextIsolation: true, sandbox: true },
  });
  setupWin.loadFile(dist('setup.html'), { query: { redirect: REDIRECT_URI, player } });
  const own = setupWin;
  setupWin.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  own.on('closed', () => { if (setupWin === own) setupWin = null; });
}

// ---------------------------------------------------------------------------
// Tela de configurações
// ---------------------------------------------------------------------------
async function openSettings(section = '') {
  if (settingsWin) {
    if (settingsWin.isMinimized()) settingsWin.restore();
    settingsWin.moveTop();
    return settingsWin.focus();
  }
  // ao lado do painel, que fica sempre por cima
  const { d } = await targetDisplay();
  const { content: rect, panel } = overlayBounds(d);
  const wa = d.workArea;
  const width = Math.min(780, wa.width);
  const height = Math.min(640, wa.height);
  const left = cfg.anchor.startsWith('left');
  const free = panel ? (left ? wa.x + wa.width - (rect.x + rect.width) : rect.x - wa.x) : 0;
  const gap = Math.max(0, Math.round((free - width) / 2));
  const x = !panel ? wa.x + Math.round((wa.width - width) / 2) : left ? wa.x + wa.width - width - gap : wa.x + gap;
  settingsWin = createWindow({
    x,
    y: wa.y + Math.round((wa.height - height) / 2),
    width,
    height,
    minWidth: 660,
    minHeight: 460,
    title: 'Leitão Music — configurações',
    autoHideMenuBar: true,
    backgroundColor: '#121214',
    icon: assets('icon.png'),
    webPreferences: { preload: dist('preload.js'), contextIsolation: true, sandbox: true },
  });
  if (isOpen) settingsWin.setAlwaysOnTop(true, 'screen-saver'); // o painel fica sempre por cima das outras
  settingsWin.loadFile(dist('settings.html'), { hash: section });
  settingsWin.on('blur', closeIfLeft);
  settingsWin.on('closed', () => {
    settingsWin = null;
    if (isOpen && !win?.isFocused()) close();
  });
}

function currentSettings(): Settings {
  const { anchor, displayId, scale, background, backdrop, blur, peek, peekMs, showQueue, showTabs, hoverEdge, shortcut, shortcutsOff, players } = cfg;
  return {
    anchor, displayId, scale, background, backdrop, blur, peek, peekMs, showQueue, showTabs, hoverEdge, shortcut, shortcutsOff, players,
    displays: screen.getAllDisplays().map((d, i) => ({ id: d.id, label: `Monitor ${i + 1} (${d.size.width}×${d.size.height})` })),
    gnomeBlur: isGnomeWayland ? cfg.gnomeBlur : null,
    autostart: getAutostart(),
    hasYoutubeKey: !!cfg.youtubeKey,
    loggedIn: spotify.isLoggedIn,
    canLike: spotify.canLike,
  };
}

async function saveSettings(patch: SettingsPatch): Promise<string | undefined> {
  const { autostart, gnomeBlur, ...rest } = patch;
  const before = { ...cfg };
  if (autostart !== undefined) setAutostart(autostart);
  update(rest);

  let message: string | undefined;
  if (gnomeBlur != null && isGnomeWayland) message = await setGnomeBlur(gnomeBlur);
  if (rest.shortcut !== undefined || rest.shortcutsOff !== undefined) {
    if (!(await applyShortcut())) {
      update({ shortcut: before.shortcut, shortcutsOff: before.shortcutsOff });
      await applyShortcut();
      message = 'Outro programa já usa esse atalho. Escolha outro.';
    }
  }
  // reabre no lugar novo; o resto vale na próxima abertura
  if (isOpen) reopenPanel();
  return message;
}

/** Painel aberto ao lado das configurações: aplica a mudança sem tirar o foco delas. */
async function reopenPanel() {
  if (!win) return;
  const { d } = await targetDisplay();
  // mesmo lugar e mesmo tipo de fundo: a captura que já está na tela serve
  const keep = shotKey(overlayBounds(d).rect) === shownShot;
  isOpen = false;
  if (!keep) {
    win.hide();
    await new Promise((r) => setTimeout(r, 400)); // espera o sistema terminar de sumir com a janela, senão ela sai na captura
  }
  open(false, keep);
}

async function setGnomeBlur(on: boolean): Promise<string> {
  cfg.gnomeBlur = on;
  saveConfig(cfg);
  try {
    if (!on) { await removeExtension(); return 'Extensão removida.'; }
    await installExtension(assets('gnome-extension'));
    return EXTENSION_NOTICE;
  } catch (e) {
    console.error('[gnome]', e);
    return 'Não consegui mudar a extensão do GNOME. Veja o log.';
  }
}

ipcMain.handle('get-settings', () => currentSettings());
ipcMain.handle('save-settings', async (_e, patch: SettingsPatch) => {
  const message = await saveSettings(patch);
  return { settings: currentSettings(), message };
});
ipcMain.on('preview-blur', (_e, amount: number) => win?.webContents.send('blur-amount', Number(amount) || 0));
ipcMain.on('show-panel', () => { if (!isOpen) open(false); });
ipcMain.on('youtube-setup', () => openSetup('ytmusic'));
ipcMain.handle('logout', () => { spotify.logout(); libraryCache = null; buildTray(); });

// ---------------------------------------------------------------------------
// Bandeja
// ---------------------------------------------------------------------------
function update(patch: Partial<Config>) {
  Object.assign(cfg, patch);
  saveConfig(cfg);
  buildTray();
}

const EXTENSION_NOTICE = 'Saia da sessão e entre de novo pra ativar o desfoque.';

/** No Wayland o fundo desfocado depende da extensão do GNOME. */
async function setupGnome() {
  if (process.env.LEITAO_DEV) describeGnome().then((info) => console.info('[gnome]', info));
  if (!cfg.gnomeBlur) return;
  try {
    const fresh = !extensionInstalled();
    await installExtension(assets('gnome-extension'));
    if (fresh) notify('Leitão Music', EXTENSION_NOTICE);
  } catch (e) {
    console.warn('[gnome] extensão:', (e as Error).message);
  }
}

const shortcutOn = (id: ShortcutId) => !cfg.shortcutsOff.includes(id);

/** Registra (ou tira) os atalhos globais. Devolve false se o sistema recusar o de abrir. */
async function applyShortcut(): Promise<boolean> {
  globalShortcut.unregisterAll();
  const on = shortcutOn('toggle');
  const settingsOn = shortcutOn('settingsAnywhere');
  if (!isGnomeWayland) {
    if (settingsOn && !globalShortcut.register(SETTINGS_SHORTCUT, () => openSettings())) {
      console.warn(`[atalho] ${SETTINGS_SHORTCUT} já está em uso por outro programa`);
    }
    return !on || globalShortcut.register(cfg.shortcut, toggle);
  }
  try {
    await (on ? setShortcut('toggle', cfg.shortcut, launchCommand('--toggle')) : removeShortcut('toggle'));
    await (settingsOn ? setShortcut('settings', SETTINGS_SHORTCUT, launchCommand('--settings')) : removeShortcut('settings'));
    console.info(`[gnome] atalhos: painel ${on ? cfg.shortcut : 'desligado'} · configurações ${settingsOn ? SETTINGS_SHORTCUT : 'desligado'}`);
    return true;
  } catch (e) {
    console.warn('[gnome] atalho:', (e as Error).message);
    return false;
  }
}

function buildTray() {
  if (!tray) {
    // Windows: ícone colorido (o branco some na barra clara); Linux: silhueta branca
    const img = process.platform === 'win32'
      ? nativeImage.createFromPath(assets('icon.png')).resize({ width: 32, height: 32 })
      : nativeImage.createFromPath(assets('tray.png'));
    tray = new Tray(img);
    tray.setToolTip('Leitão Music');
    tray.on('click', toggle); // Windows: clique simples abre
  }
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: shortcutOn('toggle') ? `Abrir  (${cfg.shortcut.replace('CommandOrControl', 'Ctrl')})` : 'Abrir', click: () => open() },
    { label: 'Configurações…', click: () => openSettings() },
    { type: 'separator' },
    ...(spotify.isLoggedIn ? [] : [{ label: 'Conectar Spotify…', click: () => doLogin() }]),
    { label: 'Abrir pasta de configuração', click: () => shell.showItemInFolder(configPath()) },
    { label: 'Ver log', click: () => shell.openPath(logFile()) },
    { type: 'separator' },
    { label: 'Sair', click: () => app.quit() },
  ]));
  settingsWin?.webContents.send('settings-changed');
}

// ---------------------------------------------------------------------------
// Autostart (Windows via API do Electron, Linux via ~/.config/autostart)
// ---------------------------------------------------------------------------
const linuxAutostartFile = path.join(os.homedir(), '.config', 'autostart', 'leitao-music.desktop');

// a versão portátil roda de uma pasta temporária: o que abre com o sistema é o .exe original
const loginItem = process.env.PORTABLE_EXECUTABLE_FILE ? { path: process.env.PORTABLE_EXECUTABLE_FILE } : {};

function getAutostart(): boolean {
  if (isLinux) return fs.existsSync(linuxAutostartFile);
  return app.getLoginItemSettings(loginItem).openAtLogin;
}

function setAutostart(on: boolean) {
  if (!isLinux) return app.setLoginItemSettings({ openAtLogin: on, ...loginItem });
  if (!on) return fs.rmSync(linuxAutostartFile, { force: true });
  fs.mkdirSync(path.dirname(linuxAutostartFile), { recursive: true });
  fs.writeFileSync(linuxAutostartFile, [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Leitão Music',
    `Exec=${launchCommand()}`,
    'X-GNOME-Autostart-enabled=true',
    'X-GNOME-Autostart-Delay=3',
    '',
  ].join('\n'));
}

function launchCommand(extra = '') {
  const exec = process.env.APPIMAGE ?? process.execPath;
  return `"${exec}"${app.isPackaged ? '' : ` "${app.getAppPath()}"`}${extra ? ` ${extra}` : ''}`;
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------
ipcMain.on('control', (_e, action: Control) => runControl(action));
ipcMain.on('closed', () => {
  if (!isOpen && !peeking) {
    win?.hide();
    win?.setIgnoreMouseEvents(false);
  }
});

ipcMain.handle('library', async () => {
  if (authState() !== 'ok') return [];
  if (libraryCache && Date.now() - libraryCache.at < 20_000) return libraryCache.items;
  try {
    const items = await spotify.library();
    libraryCache = { at: Date.now(), items };
    return items;
  } catch (e) {
    handleError(e, 'library');
    return libraryCache?.items ?? [];
  }
});

ipcMain.handle('queue', async () => {
  if (authState() !== 'ok') return { context: null, items: [] };
  try {
    return await spotify.queue(history);
  } catch (e) {
    handleError(e, 'queue');
    return { context: null, items: [] };
  }
});

ipcMain.handle('search', async (_e, query: string) => {
  if (authState() !== 'ok') return [];
  try {
    return await spotify.search(String(query));
  } catch (e) {
    handleError(e, 'search');
    return [];
  }
});

ipcMain.handle('seek', async (_e, ms: number) => {
  try {
    await spotify.seek(Number(ms) || 0);
  } catch (e) {
    handleError(e, 'seek');
  }
  schedulePoll(400);
});

ipcMain.handle('tracks', async (_e, item: LibraryItem) => {
  try {
    return await spotify.tracks(item);
  } catch (e) {
    handleError(e, 'tracks');
    return [];
  }
});

ipcMain.handle('play', async (_e, req: PlayRequest): Promise<PlayResult> => {
  try {
    return await playRequest(req);
  } catch (e) {
    handleError(e, 'play');
    return {};
  } finally {
    schedulePoll(400);
  }
});

ipcMain.handle('has-youtube-key', () => !!cfg.youtubeKey);
ipcMain.handle('save-youtube-key', (_e, key: string) => {
  const clean = String(key).trim();
  if (clean && !/^[\w-]{30,60}$/.test(clean)) return false;
  cfg.youtubeKey = clean && safeStorage.isEncryptionAvailable()
    ? `enc:${safeStorage.encryptString(clean).toString('base64')}` : clean;
  if (clean && !cfg.players.includes('ytmusic')) cfg.players = [...cfg.players, 'ytmusic'];
  saveConfig(cfg);
  buildTray();
  setupWin?.close();
  return true;
});

ipcMain.handle('get-client-id', () => cfg.clientId);
ipcMain.handle('save-client-id', async (_e, id: string) => {
  const clean = String(id).trim();
  if (!/^[a-f0-9]{32}$/i.test(clean)) return false;
  if (clean !== cfg.clientId) spotify.logout();
  cfg.clientId = clean;
  saveConfig(cfg);
  setupWin?.close();
  doLogin();
  return true;
});

// ---------------------------------------------------------------------------
// Desenvolvimento (npm run dev): recarrega o painel e, se ele estava aberto, reabre
// ---------------------------------------------------------------------------
if (process.env.LEITAO_DEV) {
  process.on('message', (msg) => {
    if (msg !== 'reload' || !win) return;
    const reopen = isOpen;
    isOpen = peeking = false;
    endPeekTimer();
    win.hide();
    win.webContents.once('did-finish-load', () => { if (reopen) setTimeout(open, 150); });
    win.webContents.reloadIgnoringCache();
  });
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
// `leitao-music --toggle` numa segunda instância abre/fecha o overlay (útil pra atalho do GNOME no Wayland)
app.on('second-instance', (_e, argv) => {
  if (argv.includes('--toggle')) toggle();
  else if (argv.includes('--settings')) openSettings();
  else open();
});
app.on('window-all-closed', () => { /* vive na bandeja */ });
app.on('will-quit', () => globalShortcut.unregisterAll());

app.whenReady().then(() => {
  cfg = loadConfig();
  spotify = new Spotify(() => cfg.clientId);
  spotify.lastDeviceId = cfg.lastDeviceId;
  if (isGnomeWayland) setupGnome();

  // No Linux o compositor às vezes ignora a transparência se a janela nasce junto com o "ready".
  setTimeout(() => {
    createOverlay();
    buildTray();

    applyShortcut().then((ok) => { if (!ok) console.warn(`[shortcut] não foi possível registrar ${cfg.shortcut}`); });
    if (isWayland && !isGnomeWayland) {
      console.info(`[wayland] atalhos globais podem não funcionar. Crie um atalho no GNOME com: ${launchCommand('--toggle')}`);
    }
    if (!cfg.clientId) openSetup();
    initCursor();
    console.info(`[boot] Leitão Music ${app.getVersion()} · ${process.platform} · ${isWayland ? 'wayland→xwayland' : 'x11/win'}`);
    poll(); // começa a escutar o Spotify
  }, isLinux ? 400 : 0);
});
