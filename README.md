# Leitão Music

Overlay de música estilo console (PS5/PSP) para **Linux e Windows**, integrado ao Spotify.

- **Escuta o Spotify:** trocou de música (no app do Spotify, no celular, onde for), o Leitão aparece sozinho, a pilha de capas desliza até o álbum que está tocando e mostra a faixa nova. Depois de alguns segundos ele some. Nesse modo ele não rouba o foco e os cliques passam direto.
- **Abrir pra escolher música:** na borda aparece a pilha de capas, com o fundo suavemente desfocado. Clique na capa pra tocar ou no nome pra ver as faixas do álbum e escolher uma. Também dá pra usar a tela toda, com o fundo em matriz de pontos de LED.
- **Toca mesmo com tudo fechado:** sem nada ativo, volta pro último dispositivo do Spotify ou abre o Spotify já na música. Com o YouTube Music cadastrado, pergunta onde tocar.

## Instalar

| Sistema | Arquivo |
|---|---|
| Ubuntu/Debian | `LeitaoMusic-1.0.0-amd64.deb` → `sudo apt install ./LeitaoMusic-1.0.0-amd64.deb` |
| Qualquer Linux | `LeitaoMusic-1.0.0-x86_64.AppImage` → `chmod +x` e executar |
| Windows | `LeitaoMusic-Portable-1.0.0.exe` (roda sem instalar) ou `LeitaoMusic-Setup-1.0.0.exe` (instalador, gerado pelo GitHub Actions) |

## Primeiro uso

1. https://developer.spotify.com/dashboard → **Create app**
2. Redirect URI: `http://127.0.0.1:8888/callback`
3. Marque **Web API**, salve e cole o **Client ID** na janela do Leitão
4. Autorize no navegador. A página só diz "Conectado" depois que o token foi obtido de verdade. Se der erro, ela mostra o motivo.

> ⚠️ Desde fev/2026 o Spotify exige **Premium** para apps em modo de desenvolvimento, com até 5 usuários por Client ID.

Se algo falhar: bandeja → **Ver log** (`~/.config/leitao-music/leitao-music.log` ou `%APPDATA%\leitao-music\leitao-music.log`).

## Controles

| Ação | Teclado | Mouse | Gamepad |
|---|---|---|---|
| Abrir / fechar | `Ctrl+Alt+M` ou encostar o mouse na borda | ícone da bandeja | — |
| Navegar | ↑ ↓ | roda | D-pad / analógico |
| Tocar a música, o álbum ou a playlist (e abrir a lista) | — | clique na capa | — |
| Só abrir a lista, sem tocar | `O` | clique no nome | △ / Y |
| Abrir álbum / tocar faixa | Enter | clique na faixa | ✕ / A |
| Voltar | Esc | — | ○ / B |
| Fechar | Esc | clique fora | ○ / B |
| Buscar música, álbum ou playlist sua | `/` ou `Ctrl+F` | aba Buscar | — |
| Avançar / voltar na música | `Shift` + → ← | clique na barra de progresso | — |
| Curtir a música que está tocando | `L` | coração ao lado do nome | □ / X |
| Play/pause | Espaço | — | Options |
| Anterior / próxima | ← → | — | D-pad ← → |

Se a animação automática estiver na tela, o atalho ou o hover transformam ela no modo interativo.

## Configurações

`Ctrl+Alt+,` de qualquer lugar, `Ctrl+,` com o painel aberto ou bandeja → **Configurações…**

- **Geral:** iniciar com o sistema, abrir pela borda, o que acontece quando a música troca, fila e abas
- **Aparência:** estilo e intensidade do fundo desfocado, posição, monitor, tamanho e área. Dá pra deixar o painel aberto ao lado e ver as mudanças na hora
- **Atalhos:** todos os atalhos, com explicação. Dá pra desligar cada um e trocar a combinação que abre o painel
- **Contas:** Spotify, YouTube Music e a chave do YouTube

## Linux / Wayland

O app roda via XWayland. No GNOME ele cria sozinho o atalho `Ctrl+Alt+M` em Configurações → Teclado → Atalhos personalizados. O hover na borda pode não funcionar quando o mouse está sobre um app Wayland nativo. Em outros ambientes Wayland, crie um atalho com o comando:

```bash
leitao-music --toggle
```

### Fundo desfocado no GNOME

No Wayland um app não enxerga o que está atrás da própria janela, então o Leitão instala uma extensão pequena do GNOME na primeira vez que abre. Saia da sessão e entre de novo pra ativar. Ela só entrega ao app uma miniatura (1/10 do tamanho) da área do painel. Dá pra desligar na bandeja; sem ela, o painel fica transparente. No X11 e no Windows não precisa de nada.

## Desenvolvimento

```bash
npm install
npm run dev             # abre e aplica as mudanças sozinho enquanto você edita (Linux e Windows)
npm start               # build + abre
npm run dist:linux      # AppImage + .deb
npm run dist:win        # .exe (instalador + portátil); no Linux o instalador precisa de Wine, o portátil não
```

O ícone do `.exe` e os metadados são gravados por `scripts/after-pack.cjs` (resedit, JS puro). Isso funciona sem Wine.

**Instalador do Windows pelo GitHub:** suba o repositório e crie uma tag. O workflow `.github/workflows/build.yml` gera `.exe`, `.AppImage` e `.deb` e cria uma Release:

```bash
git tag v1.0.0 && git push --tags
```

```
src/main/main.ts        overlay, escuta do Spotify, modo automático, atalho, bandeja, log
src/main/spotify.ts     OAuth PKCE + Web API (biblioteca, faixas, player)
src/main/ytmusic.ts     abrir músicas no YouTube Music
src/main/gnome.ts       ponte com a extensão do GNOME (fundo borrado no Wayland)
assets/gnome-extension/ a extensão
src/renderer/           UI: pilha de capas, lista de faixas, fundo borrado, matriz, gamepad
scripts/after-pack.cjs  ícone/metadados no .exe
assets/                 ícones (gerados), bandeja
```
