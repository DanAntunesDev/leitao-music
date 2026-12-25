// Todos os atalhos do app: a tela de configurações lista e o painel consulta daqui.

export interface Shortcut {
  id: ShortcutId;
  keys: string[];        // como aparece na tela (cada item é uma tecla ou combinação)
  title: string;
  about: string;
}

export type ShortcutId =
  | 'toggle' | 'move' | 'jump' | 'confirm' | 'openList' | 'back' | 'tabs' | 'tabNumber' | 'search'
  | 'playPause' | 'prevNext' | 'seek' | 'like' | 'mediaKeys' | 'settings' | 'settingsAnywhere' | 'gamepad';

/** Vale no sistema todo, igual ao de abrir o painel. */
export const SETTINGS_SHORTCUT = 'CommandOrControl+Alt+,';

export const SHORTCUTS: Shortcut[] = [
  { id: 'toggle', keys: [], title: 'Abrir e fechar o painel', about: 'Funciona em qualquer lugar, mesmo com outro programa em foco.' },
  { id: 'move', keys: ['↑', '↓'], title: 'Navegar', about: 'Passa pelas capas ou, com um álbum aberto, pelas faixas.' },
  { id: 'jump', keys: ['PgUp', 'PgDn', 'Home', 'End'], title: 'Navegar rápido', about: 'Pula de 5 em 5 ou vai direto pro começo e pro fim.' },
  { id: 'confirm', keys: ['Enter'], title: 'Tocar ou abrir', about: 'Toca a música selecionada. Em álbum ou playlist, abre a lista de faixas.' },
  { id: 'openList', keys: ['O'], title: 'Ver as faixas', about: 'Abre o álbum da música selecionada sem tocar nada.' },
  { id: 'back', keys: ['Esc'], title: 'Voltar', about: 'Sai da lista de faixas ou da busca. Se já estiver na pilha, fecha o painel.' },
  { id: 'tabs', keys: ['Tab', 'Shift + Tab'], title: 'Trocar de aba', about: 'Vai pra próxima aba ou pra anterior.' },
  { id: 'tabNumber', keys: ['1', 'a', '5'], title: 'Ir direto pra uma aba', about: 'Cada número abre uma aba, na ordem em que aparecem.' },
  { id: 'search', keys: ['/', 'Ctrl + F'], title: 'Buscar', about: 'Abre a busca de músicas, álbuns e das suas playlists.' },
  { id: 'playPause', keys: ['Espaço'], title: 'Tocar e pausar', about: 'Pausa ou continua o que está tocando.' },
  { id: 'prevNext', keys: ['←', '→'], title: 'Música anterior e próxima', about: 'Troca a música que está tocando.' },
  { id: 'seek', keys: ['Shift + ←', 'Shift + →'], title: 'Voltar e avançar na música', about: 'Anda 10 segundos pra trás ou pra frente.' },
  { id: 'like', keys: ['L'], title: 'Curtir', about: 'Curte a música que está tocando ou tira das Músicas Curtidas.' },
  { id: 'mediaKeys', keys: ['⏯', '⏮', '⏭'], title: 'Teclas de mídia', about: 'Valem com o painel aberto. Fora dele, quem responde é o sistema.' },
  { id: 'settings', keys: ['Ctrl + ,'], title: 'Abrir as configurações', about: 'Abre esta tela com o painel aberto.' },
  { id: 'settingsAnywhere', keys: ['Ctrl + Alt + ,'], title: 'Configurações de qualquer lugar', about: 'Abre esta tela mesmo com o painel fechado ou com outro programa em foco.' },
  { id: 'gamepad', keys: ['Controle'], title: 'Controle de videogame', about: 'Direcional navega, ✕/A toca, △/Y mostra as faixas, □/X curte, ○/B volta e L1/R1 troca de aba.' },
];
