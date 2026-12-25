import type { BridgeApi } from '../main/shared';

declare global {
  interface Window { leitao: BridgeApi }
}

const params = new URLSearchParams(location.search);
const redirect = params.get('redirect') ?? '';
const input = document.getElementById('cid') as HTMLInputElement;
const err = document.getElementById('err')!;

document.getElementById('redirect')!.textContent = redirect;
document.getElementById('copy')!.addEventListener('click', () => navigator.clipboard.writeText(redirect));

window.leitao.getClientId().then((id) => (input.value = id));

async function save() {
  err.textContent = '';
  const ok = await window.leitao.saveClientId(input.value);
  if (!ok) err.textContent = 'Client ID inválido (são 32 caracteres hex).';
}

document.getElementById('save')!.addEventListener('click', save);
input.addEventListener('keydown', (e) => e.key === 'Enter' && save());

// ------------------------------------------------------------------ YouTube Music
const yt = params.get('player') === 'ytmusic';
document.getElementById('spotify')!.hidden = yt;
document.getElementById('ytmusic')!.hidden = !yt;
if (yt) document.title = 'Leitão Music — configurar YouTube Music';

const ykey = document.getElementById('ykey') as HTMLInputElement;
const yerr = document.getElementById('yerr')!;
window.leitao.hasYoutubeKey().then((has) => { if (has) ykey.placeholder = 'já configurada'; });
if (yt) ykey.focus();

async function saveKey() {
  yerr.textContent = '';
  if (!(await window.leitao.saveYoutubeKey(ykey.value))) yerr.textContent = 'Essa chave não parece válida.';
}
document.getElementById('ysave')!.addEventListener('click', saveKey);
ykey.addEventListener('keydown', (e) => e.key === 'Enter' && saveKey());
