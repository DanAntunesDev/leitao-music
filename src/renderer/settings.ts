import type { Anchor, Backdrop, BridgeApi, Settings, SettingsPatch } from '../main/shared';
import { SHORTCUTS, ShortcutId } from '../main/shortcuts';

declare global {
  interface Window { leitao: BridgeApi }
}

const api = window.leitao;
const nav = document.getElementById('nav')!;
const main = document.getElementById('main')!;
const notice = document.getElementById('notice')!;
let s: Settings;

// ------------------------------------------------------------------ peças
type Child = Node | string;
function el(tag: string, cls = '', ...children: Child[]) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...children);
  return e;
}

function row(title: string, about: string, ...controls: Child[]) {
  return el('div', 'row', el('div', 'txt', el('div', 'title', title), el('div', 'about', about)), el('div', 'ctl', ...controls));
}

function toggle(label: string, on: boolean, change: (on: boolean) => void) {
  const b = el('button', 'switch') as HTMLButtonElement;
  b.setAttribute('role', 'switch');
  b.setAttribute('aria-label', label);
  b.setAttribute('aria-checked', String(on));
  b.addEventListener('click', () => change(!on));
  return b;
}

function select<T extends string>(label: string, value: T, options: [T, string][], change: (v: T) => void) {
  const e = el('select') as HTMLSelectElement;
  e.setAttribute('aria-label', label);
  for (const [v, text] of options) e.append(new Option(text, v, false, v === value));
  e.addEventListener('change', () => change(e.value as T));
  return e;
}

function button(text: string, click: () => void) {
  const b = el('button', 'btn', text);
  b.addEventListener('click', click);
  return b;
}

let noticeTimer: number | undefined;
function say(text: string) {
  notice.textContent = text;
  notice.classList.add('show');
  clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => notice.classList.remove('show'), 4000);
}

async function save(patch: SettingsPatch) {
  const res = await api.saveSettings(patch);
  s = res.settings;
  if (res.message) say(res.message);
  render();
}

// ------------------------------------------------------------------ seções
const ANCHORS: [Anchor, string][] = [
  ['left-top', 'Esquerda, no topo'], ['left-center', 'Esquerda, no centro'], ['left-bottom', 'Esquerda, embaixo'],
  ['right-top', 'Direita, no topo'], ['right-center', 'Direita, no centro'], ['right-bottom', 'Direita, embaixo'],
];

const BACKDROPS: [Backdrop, string][] = [
  ['soft', 'Só desfocado'], ['tint', 'Com a cor da capa'], ['dots', 'Em pontos de LED'],
];

function general() {
  return [
    row('Iniciar com o sistema', 'Fica na bandeja, sem abrir o painel.', toggle('Iniciar com o sistema', s.autostart, (autostart) => save({ autostart }))),
    row('Abrir pela borda da tela', 'Encoste o mouse na borda onde o painel fica.', toggle('Abrir pela borda da tela', s.hoverEdge, (hoverEdge) => save({ hoverEdge }))),
    row('Quando a música trocar', 'O painel aparece sozinho, sem atrapalhar o que você está fazendo.', select('Quando a música trocar', s.peek, [
      ['full', 'Mostrar o painel'], ['minimal', 'Mostrar só as capas'], ['off', 'Não mostrar'],
    ], (peek) => save({ peek }))),
    row('Tempo na tela', 'Quanto tempo ele fica quando aparece sozinho.', select('Tempo na tela', String(s.peekMs), [
      ['3000', '3 segundos'], ['5000', '5 segundos'], ['8000', '8 segundos'],
    ], (v) => save({ peekMs: Number(v) }))),
    row('Mostrar a fila', 'Aba com o que já tocou, o que está tocando e o que vem depois.', toggle('Mostrar a fila', s.showQueue, (showQueue) => save({ showQueue }))),
    row('Mostrar as abas', 'Sem elas, tudo aparece numa pilha só.', toggle('Mostrar as abas', s.showTabs, (showTabs) => save({ showTabs }))),
  ];
}

function look() {
  const value = el('span', 'value', String(s.blur));
  const range = el('input') as HTMLInputElement;
  Object.assign(range, { type: 'range', min: '0', max: '30', step: '1', value: String(s.blur) });
  range.setAttribute('aria-label', 'Intensidade do desfoque');
  range.addEventListener('input', () => { value.textContent = range.value; api.previewBlur(Number(range.value)); });
  range.addEventListener('change', () => save({ blur: Number(range.value) }));
  return [
    row('Ver as mudanças', 'O painel fica aberto ao lado enquanto você ajusta.', button('Abrir o painel', () => api.showPanel())),
    row('Fundo', 'Desfoca só em volta do painel, nunca a tela.', select('Fundo', s.backdrop, BACKDROPS, (backdrop) => save({ backdrop }))),
    row('Intensidade do desfoque', '0 deixa o fundo nítido.', range, value),
    ...(s.gnomeBlur === null ? [] : [row('Extensão do GNOME', 'No Wayland, o desfoque depende dela. Ao ligar, saia da sessão e entre de novo.', toggle('Extensão do GNOME', s.gnomeBlur, (gnomeBlur) => save({ gnomeBlur })))]),
    row('Posição', 'Em que canto da tela o painel aparece.', select('Posição', s.anchor, ANCHORS, (anchor) => save({ anchor }))),
    row('Monitor', 'Onde abrir quando há mais de um.', select('Monitor', String(s.displayId ?? ''), [
      ['', 'Onde está o mouse'], ...s.displays.map((d): [string, string] => [String(d.id), d.label]),
    ], (v) => save({ displayId: v ? Number(v) : null }))),
    row('Tamanho', '', select('Tamanho', String(s.scale), [
      ['0.8', '80%'], ['0.9', '90%'], ['1', '100%'], ['1.15', '115%'], ['1.3', '130%'],
    ], (v) => save({ scale: Number(v) }))),
    row('Área', 'Onde o painel atua quando está aberto.', select('Área', s.background, [
      ['panel', 'Só no painel'], ['transparent', 'Tela toda, transparente'], ['matrix', 'Tela toda, matriz de pontos'],
    ], (background) => save({ background }))),
  ];
}

const pretty = (accelerator: string) => accelerator.replace('CommandOrControl', 'Ctrl').split('+').join(' + ');

function shortcuts() {
  return SHORTCUTS.map(({ id, keys, title, about }) => {
    const on = !s.shortcutsOff.includes(id);
    const flip = toggle(title, on, () => save({ shortcutsOff: on ? [...s.shortcutsOff, id] : s.shortcutsOff.filter((x: ShortcutId) => x !== id) }));
    const caps = el('div', 'keys', ...(id === 'toggle' ? [pretty(s.shortcut)] : keys).map((k) => el(k === 'a' ? 'span' : 'kbd', '', k)));
    const r = id === 'toggle' ? row(title, about, caps, recorder(), flip) : row(title, about, caps, flip);
    r.classList.toggle('off', !on);
    return r;
  });
}

/** Botão que escuta a próxima combinação e troca o atalho global. */
function recorder() {
  const b = button('Trocar', () => {
    b.textContent = 'Aperte as teclas…';
    b.classList.add('recording');
    addEventListener('keydown', listen, true);
    b.addEventListener('blur', stop);
  });
  const stop = () => {
    removeEventListener('keydown', listen, true);
    b.removeEventListener('blur', stop);
    b.textContent = 'Trocar';
    b.classList.remove('recording');
  };
  const listen = (e: KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) return; // espera a tecla principal
    if (e.key === 'Escape') return stop();
    const mods = [e.ctrlKey && 'CommandOrControl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Super'].filter(Boolean);
    const key = /^Key[A-Z]$|^Digit\d$/.test(e.code) ? e.code.slice(-1) : /^F\d{1,2}$/.test(e.code) ? e.code : null;
    if (!key) return say('Use uma letra, um número ou uma tecla F.');
    if (!/^F/.test(e.code) && !e.ctrlKey && !e.altKey && !e.metaKey) return say('Junte com Ctrl, Alt ou Super.');
    stop();
    save({ shortcut: [...mods, key].join('+') });
  };
  return b;
}

function accounts() {
  return [
    row('Spotify', s.loggedIn ? 'Conectado.' : 'Conecte pra ver sua biblioteca e tocar músicas.',
      button('Client ID', () => api.control('setup')),
      s.loggedIn ? button('Desconectar', async () => { await api.logout(); load(); }) : button('Conectar', () => api.control('login'))),
    ...(s.loggedIn && !s.canLike ? [row('Curtir músicas', 'Falta autorizar no Spotify. Só precisa uma vez.', button('Autorizar', () => api.control('login')))] : []),
    row('Tocar no Spotify', 'Entra na escolha quando nada está tocando.', toggle('Tocar no Spotify', s.players.includes('spotify'), () => flipPlayer('spotify'))),
    row('Tocar no YouTube Music', 'Com os dois ligados, o painel pergunta onde tocar.', toggle('Tocar no YouTube Music', s.players.includes('ytmusic'), () => flipPlayer('ytmusic'))),
    row('Chave do YouTube', s.hasYoutubeKey ? 'Configurada: a música abre já tocando.' : 'Opcional: sem ela, o YouTube Music abre na busca.', button(s.hasYoutubeKey ? 'Trocar' : 'Configurar', () => api.openYoutubeSetup())),
  ];
}

function flipPlayer(p: 'spotify' | 'ytmusic') {
  const next = s.players.includes(p) ? s.players.filter((x) => x !== p) : [...s.players, p];
  if (!next.length) return say('Deixe pelo menos um player ligado.');
  save({ players: next });
}

const SECTIONS: [string, string, () => HTMLElement[]][] = [
  ['Geral', '', general],
  ['Aparência', '', look],
  ['Atalhos', 'Desligue os que não usa. Os do painel só valem com ele aberto.', shortcuts],
  ['Contas', '', accounts],
];
let current = Math.max(0, SECTIONS.findIndex(([name]) => name === decodeURIComponent(location.hash.slice(1))));

function render() {
  const [name, sub, build] = SECTIONS[current];
  const scroll = main.scrollTop;
  nav.replaceChildren(...SECTIONS.map(([label], i) => {
    const b = el('button', i === current ? 'active' : '', label);
    b.addEventListener('click', () => { current = i; main.scrollTop = 0; render(); });
    return b;
  }));
  main.replaceChildren(el('h1', '', name), ...(sub ? [el('p', 'sub', sub)] : []), ...build());
  main.scrollTop = scroll;
}

async function load() {
  s = await api.getSettings();
  render();
}
api.onSettingsChanged(load);
load();
