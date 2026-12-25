import { net, shell } from 'electron';

/**
 * Abre uma música no YouTube Music. Com a chave da YouTube Data API do usuário,
 * acha o vídeo e abre direto tocando; sem ela (ou se a busca falhar), abre a
 * busca já preenchida.
 */
export async function openInYtMusic(query: string, apiKey: string): Promise<'playing' | 'search'> {
  if (apiKey) {
    try {
      const url = new URL('https://www.googleapis.com/youtube/v3/search');
      url.search = new URLSearchParams({ part: 'id', type: 'video', videoCategoryId: '10', maxResults: '1', q: query }).toString();
      const res = await net.fetch(url.toString(), { headers: { 'X-Goog-Api-Key': apiKey } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const id = ((await res.json()) as any).items?.[0]?.id?.videoId;
      if (id) {
        await shell.openExternal(`https://music.youtube.com/watch?v=${encodeURIComponent(id)}`);
        return 'playing';
      }
    } catch (e) {
      console.warn('[ytmusic]', (e as Error).message);
    }
  }
  await shell.openExternal(`https://music.youtube.com/search?q=${encodeURIComponent(query)}`);
  return 'search';
}
