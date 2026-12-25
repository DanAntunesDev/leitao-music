import { contextBridge, ipcRenderer } from 'electron';
import type { BridgeApi } from './shared';

const on = (channel: string) => (cb: (v: any) => void) => {
  ipcRenderer.on(channel, (_e, v) => cb(v));
};

const api: BridgeApi = {
  onOpen: on('open'),
  onPeek: on('peek'),
  onClose: on('close'),
  onNowPlaying: on('now-playing'),
  onToast: on('toast'),
  onLiked: on('liked'),
  toggleLike: () => ipcRenderer.send('toggle-like'),
  library: () => ipcRenderer.invoke('library'),
  queue: () => ipcRenderer.invoke('queue'),
  search: (query) => ipcRenderer.invoke('search', query),
  seek: (ms) => ipcRenderer.invoke('seek', ms),
  tracks: (item) => ipcRenderer.invoke('tracks', item),
  play: (req) => ipcRenderer.invoke('play', req),
  control: (action) => ipcRenderer.send('control', action),
  closed: () => ipcRenderer.send('closed'),
  saveClientId: (id) => ipcRenderer.invoke('save-client-id', id),
  getClientId: () => ipcRenderer.invoke('get-client-id'),
  saveYoutubeKey: (key) => ipcRenderer.invoke('save-youtube-key', key),
  hasYoutubeKey: () => ipcRenderer.invoke('has-youtube-key'),
  onBlurAmount: on('blur-amount'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  saveSettings: (patch) => ipcRenderer.invoke('save-settings', patch),
  onSettingsChanged: on('settings-changed'),
  previewBlur: (amount) => ipcRenderer.send('preview-blur', amount),
  showPanel: () => ipcRenderer.send('show-panel'),
  logout: () => ipcRenderer.invoke('logout'),
  openYoutubeSetup: () => ipcRenderer.send('youtube-setup'),
};

contextBridge.exposeInMainWorld('leitao', api);
