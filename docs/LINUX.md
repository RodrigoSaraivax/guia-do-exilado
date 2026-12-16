# Linux

Guia curto para rodar o Guia do Exilado no Ubuntu (sessão Wayland, Path of Exile 2 pela Steam/Proton). O mesmo passo a passo em inglês está [abaixo](#english).

O app no Linux usa X11 ou XWayland para ver a janela do jogo e enviar Ctrl+C, Ctrl+V e Enter. Não lê a memória do jogo.

## Instalar e gerar o AppImage

Requisitos: `git`, `curl`, `build-essential` e `libx11-6`, que o desktop já traz. `xdotool` é opcional e ajuda a devolver o foco ao jogo (`sudo apt install xdotool`). As teclas vão direto para a janela do jogo (XSendEvent), não pelo XTest: o portal de input do Xwayland pode descartar o XTest. Não é preciso entrar no grupo `input`.

```bash
# Node.js 22
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
. "$HOME/.nvm/nvm.sh"
nvm install 22

git clone https://github.com/zahduk/guia-do-exilado.git
cd guia-do-exilado
npm install
# Se o binário do Electron não veio no npm install:
node node_modules/electron/install.js
npm run build
npm run dist:linux
```

O AppImage fica em `release/`, com nome `Guia do Exilado-<versão>-linux.AppImage`. `dist:linux` já executa o `build`; o comando separado acima é o mesmo que se usa para conferir o app antes de empacotar.

Enquanto esta mudança não estiver na branch principal do projeto, clone o fork e a branch com o suporte a Linux:

```bash
git clone -b cursor/linux-poe2-f728 https://github.com/RodrigoSaraivax/guia-do-exilado.git
```

O script `scripts/install-linux.sh` faz esses passos, copia o AppImage para `~/.local/bin` e cria o atalho `.desktop`.

```bash
./scripts/install-linux.sh
```

## Abrir o app

```bash
chmod +x "release/Guia do Exilado-"*.AppImage
"./release/Guia do Exilado-"*.AppImage --ozone-platform-hint=auto
```

No Wayland, se Ctrl+D, F5 ou F6 não fizerem nada com o jogo em foco, feche o app e abra com XWayland:

```bash
"./release/Guia do Exilado-"*.AppImage --ozone-platform=x11
```

O atalho criado pelo script usa `--ozone-platform-hint=auto`. Para trocar, edite `~/.local/share/applications/guia-do-exilado.desktop` e mude a linha `Exec=`.

## Client.txt e filtro de itens

O app procura o log em instalações Steam comuns, entre elas:

- `~/.steam/debian-installation/steamapps/common/Path of Exile 2/logs/Client.txt`
- `~/.steam/steam/steamapps/common/Path of Exile 2/logs/Client.txt`
- `~/.local/share/Steam/steamapps/common/Path of Exile 2/logs/Client.txt`
- Steam Flatpak em `~/.var/app/com.valvesoftware.Steam/`
- Steam Snap em `~/snap/steam/common/`
- outras bibliotecas listadas em `libraryfolders.vdf`

O filtro de itens fica no prefixo Proton do PoE2 (appid 2694490):

`.../steamapps/compatdata/2694490/pfx/drive_c/users/steamuser/Documents/My Games/Path of Exile 2`

Se o rodapé não achar o log, em **Configurações → Integrações** escolha o `Client.txt` na pasta `logs` do jogo. Se o filtro não aparecer, o usuário do Proton pode não ser `steamuser`: escolha a pasta `My Games/Path of Exile 2` dentro do prefixo.

## Limitações

- Atalhos globais com o jogo em foco, no Wayland, dependem de `--ozone-platform=x11` (XWayland instalado). Com `--ozone-platform-hint=auto` eles podem não disparar.
- Os painéis não se alinham à janela do jogo: caem no monitor que está sob o mouse.
- Devolver o foco ao jogo funciona melhor com `xdotool`. Sem ele, alguns desktops ignoram o pedido.
- A atualização automática não baixa o AppImage. O botão abre a página de releases.
- Use o jogo em janela ou tela cheia sem bordas.

## Se algo falhar

O log de diagnóstico fica em `~/.config/Guia do Exilado/debug.log`. Procure estas linhas:

- `atalhos registrados` — a tecla foi aceita
- `atalho NÃO registrado` — outro programa está com a tecla, ou o Wayland não entregou o atalho
- `janela ativa` com `"jogo": true` — a janela do PoE2 foi reconhecida
- `tecla enviada` — Ctrl+C, o chat ou Esc foi mandado ao jogo
- `clipboard lido` — a área de transferência foi lida (`item: true` quando o texto parece um item)
- `log do jogo` — caminho do Client.txt
- `linux: X11 indisponível` — falta `DISPLAY`, XWayland ou `libxtst6`

---

## English

Short guide for Ubuntu (Wayland session, Path of Exile 2 through Steam/Proton). The app uses X11 or XWayland to see the game window and to send Ctrl+C, Ctrl+V and Enter. It does not read game memory.

### Install and build the AppImage

You need `git`, `curl`, `build-essential`, and `libx11-6`, which a desktop already has. `xdotool` is optional and helps put focus back on the game (`sudo apt install xdotool`). Keys are delivered straight to the game window (XSendEvent), not through XTest: Xwayland's input portal can drop XTest events. The `input` group is not required.

```bash
# Node.js 22
curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
. "$HOME/.nvm/nvm.sh"
nvm install 22

git clone https://github.com/zahduk/guia-do-exilado.git
cd guia-do-exilado
npm install
# If the Electron binary is missing after npm install:
node node_modules/electron/install.js
npm run build
npm run dist:linux
```

The AppImage is written to `release/` as `Guia do Exilado-<version>-linux.AppImage`. `dist:linux` already runs the build; the separate `npm run build` above is how you check the app before packaging.

Until this change is on the project's main branch, clone the fork and the Linux branch:

```bash
git clone -b cursor/linux-poe2-f728 https://github.com/RodrigoSaraivax/guia-do-exilado.git
```

`scripts/install-linux.sh` runs these steps, copies the AppImage to `~/.local/bin`, and writes the `.desktop` launcher.

```bash
./scripts/install-linux.sh
```

### Run

```bash
chmod +x "release/Guia do Exilado-"*.AppImage
"./release/Guia do Exilado-"*.AppImage --ozone-platform-hint=auto
```

On Wayland, if Ctrl+D, F5 or F6 do nothing while the game is focused, quit and start with XWayland:

```bash
"./release/Guia do Exilado-"*.AppImage --ozone-platform=x11
```

The launcher from the script uses `--ozone-platform-hint=auto`. Edit `Exec=` in `~/.local/share/applications/guia-do-exilado.desktop` to switch.

### Client.txt and the loot filter

The log is searched in common Steam installs, including:

- `~/.steam/debian-installation/steamapps/common/Path of Exile 2/logs/Client.txt`
- `~/.steam/steam/steamapps/common/Path of Exile 2/logs/Client.txt`
- `~/.local/share/Steam/steamapps/common/Path of Exile 2/logs/Client.txt`
- Flatpak Steam under `~/.var/app/com.valvesoftware.Steam/`
- Snap Steam under `~/snap/steam/common/`
- other libraries listed in `libraryfolders.vdf`

The loot filter lives in the PoE2 Proton prefix (appid 2694490):

`.../steamapps/compatdata/2694490/pfx/drive_c/users/steamuser/Documents/My Games/Path of Exile 2`

If the footer does not find the log, pick `Client.txt` from the game's `logs` folder in **Settings → Integrations**. If the filter does not show up, the Proton user may not be `steamuser`: pick the `My Games/Path of Exile 2` folder inside the prefix.

### Limitations

- Global hotkeys while the game is focused on Wayland need `--ozone-platform=x11` (XWayland installed). With `--ozone-platform-hint=auto` they may not fire.
- Panels are not aligned to the game window. They open on the monitor under the mouse.
- Returning focus to the game works better with `xdotool`. Without it, some desktops ignore the request.
- Automatic update does not download the AppImage. The button opens the releases page.
- Run the game in a window or borderless fullscreen.

### When something fails

The diagnostic log is `~/.config/Guia do Exilado/debug.log`. Look for:

- `atalhos registrados` — the hotkey was accepted
- `atalho NÃO registrado` — another program owns the key, or Wayland did not deliver it
- `janela ativa` with `"jogo": true` — the PoE2 window was recognized
- `tecla enviada` — Ctrl+C, chat or Esc was sent to the game
- `clipboard lido` — the clipboard was read (`item: true` when the text looks like an item)
- `log do jogo` — Client.txt path
- `linux: X11 indisponível` — missing `DISPLAY`, XWayland or `libxtst6`
