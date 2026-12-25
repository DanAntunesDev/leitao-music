// Tipos compartilhados entre main, preload e renderer.
import type { ShortcutId } from './shortcuts';

export type Anchor =
  | 'left-top' | 'left-center' | 'left-bottom'
  | 'right-top' | 'right-center' | 'right-bottom';

/** Como o fundo aparece atrás do painel (tela de configurações → Aparência). */
export type Backdrop = 'soft' | 'tint' | 'dots';

export type Side = 'left' | 'right';
export type VPos = 'top' | 'center' | 'bottom';

export interface NowPlaying {
  id: string;
  uri: string;
  title: string;
  artist: string;
  album: string;
  albumUri: string | null;
  cover: string | null;
  contextUri: string | null;
  durationMs: number;
  progressMs: number;
  isPlaying: boolean;
  fetchedAt: number;
}

/** Se a música que está tocando está curtida (null: ainda não se sabe). */
export interface Liked { uri: string; on: boolean | null }

export type Section = 'playing' | 'recent' | 'albums' | 'playlists' | 'queue';

export interface LibraryItem {
  id: string;          // chave única na lista (também usada pra animar a mesma capa entre atualizações)
  uri: string;
  kind: 'album' | 'playlist' | 'track';
  name: string;
  subtitle: string;    // "Álbum • 2018" / "Playlist • 34 faixas" / artistas da faixa
  cover: string | null;
  section?: Section;
  offset?: number;     // fila: <0 já tocou, 0 tocando, >0 próxima
  contextUri?: string | null;
  album?: { uri: string; name: string } | null; // faixa: o álbum dela, pra abrir a lista
}

export interface QueueContext {
  uri: string;
  kind: 'album' | 'playlist' | 'artist' | 'collection' | 'other';
  name: string;
}

export interface QueueData {
  context: QueueContext | null;
  items: LibraryItem[]; // anteriores (offset<0) → atual (0) → próximas (>0)
}

export type Tab = 'queue' | 'recent' | 'albums' | 'playlists' | 'search' | 'all';

export interface TrackItem {
  uri: string;
  name: string;
  artists: string;
  explicit: boolean;
  durationMs: number;
}

/** Players que o usuário cadastrou na bandeja. */
export type Player = 'spotify' | 'ytmusic';

export interface PlayRequest {
  item: LibraryItem;            // faixa da fila, álbum ou playlist
  track?: TrackItem;            // faixa escolhida dentro do álbum/playlist
  player?: Player;              // escolhido nos botões; sem isso o app decide
}

/** `choose`: nada tocando e há mais de um player, então o usuário escolhe. */
export interface PlayResult { choose?: Player[] }

/** O que a tela de configurações mostra. */
export interface Settings {
  anchor: Anchor;
  displayId: number | null;
  displays: { id: number; label: string }[];
  scale: number;
  background: 'panel' | 'matrix' | 'transparent';
  backdrop: Backdrop;
  blur: number;                 // 0 (nítido) a 30
  gnomeBlur: boolean | null;    // null: não se aplica a este sistema
  peek: 'full' | 'minimal' | 'off';
  peekMs: number;
  showQueue: boolean;
  showTabs: boolean;
  hoverEdge: boolean;
  autostart: boolean;
  shortcut: string;
  shortcutsOff: ShortcutId[];
  players: Player[];
  hasYoutubeKey: boolean;
  loggedIn: boolean;
  canLike: boolean;
}
export type SettingsPatch = Partial<Omit<Settings, 'displays' | 'hasYoutubeKey' | 'loggedIn'>>;

export type AuthState = 'no-client-id' | 'logged-out' | 'ok';

export interface OpenPayload {
  side: Side;
  vpos: VPos;
  scale: number;
  bg: string | null;   // dataURL do print (modo matrix), 'keep' (reaproveita) ou null (transparente)
  blur: string | null; // miniatura do que está atrás, 'keep' (reaproveita) ou null (sem captura)
  panel: boolean;      // janela do tamanho do painel (não ocupa a tela toda)
  screenH: number;     // altura do monitor: base da escala da UI nos dois modos
  auth: AuthState;
  peek?: 'full' | 'minimal'; // aberto sozinho pela troca de música (sem foco, click-through)
  showQueue: boolean;  // aba/peek "Tocando agora" com a fila
  showTabs: boolean;   // abas clicáveis (senão, lista única)
  backdrop: Backdrop;
  box: { x: number; y: number; width: number; height: number } | null; // o painel dentro da janela (null: ocupa toda)
  blurAmount: number;  // intensidade do desfoque
  shortcutsOff: ShortcutId[];
}

export type Control = 'prev' | 'next' | 'toggle' | 'login' | 'setup' | 'settings' | 'close';

export interface BridgeApi {
  onOpen(cb: (p: OpenPayload) => void): void;
  onPeek(cb: (p: { open: OpenPayload | null; np: NowPlaying }) => void): void;
  onClose(cb: () => void): void;
  onNowPlaying(cb: (np: NowPlaying | null) => void): void;
  onToast(cb: (msg: string) => void): void;
  onLiked(cb: (l: Liked) => void): void;
  toggleLike(): void;
  library(): Promise<LibraryItem[]>;
  queue(): Promise<QueueData>;
  search(query: string): Promise<LibraryItem[]>;
  seek(ms: number): Promise<void>;
  tracks(item: LibraryItem): Promise<TrackItem[]>;
  play(req: PlayRequest): Promise<PlayResult>;
  control(action: Control): void;
  closed(): void;
  saveClientId(id: string): Promise<boolean>;
  getClientId(): Promise<string>;
  saveYoutubeKey(key: string): Promise<boolean>;
  hasYoutubeKey(): Promise<boolean>;
  onBlurAmount(cb: (amount: number) => void): void;
  // tela de configurações
  getSettings(): Promise<Settings>;
  saveSettings(patch: SettingsPatch): Promise<{ settings: Settings; message?: string }>;
  onSettingsChanged(cb: () => void): void;
  previewBlur(amount: number): void;
  showPanel(): void;
  logout(): Promise<void>;
  openYoutubeSetup(): void;
}
