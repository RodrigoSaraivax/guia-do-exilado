# Linux

Guia curto para rodar o Guia do Exilado no Ubuntu (sessão Wayland, Path of Exile 2 pela Steam/Proton). O mesmo passo a passo em inglês está [abaixo](#english).

O app no Linux usa X11 ou XWayland para ver a janela do jogo e enviar Ctrl+C, Ctrl+V e Enter. Não lê a memória do jogo.

## Instalar e gerar o AppImage

Requisitos: `git`, `curl`, `build-essential` e `libx11-6`, que o desktop já traz. Ctrl+C e Ctrl+V são eventos XSendEvent na janela que tem o foco do teclado: um KeyPress do Ctrl, a letra com a máscara do Ctrl, e os soltares. Não usamos XTest, porque no GNOME ele abre o portal de controle remoto e tira o foco do jogo. Não é preciso entrar no grupo `input`.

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

O AppImage fica em `release/`, com nome `Guia do Exilado-<versão>-linux.AppImage`. A pasta descompactada `release/linux-unpacked/` sai no mesmo `dist:linux` e abre mais rápido, sem a montagem do AppImage. `dist:linux` já executa o `build`; o comando separado acima é o mesmo que se usa para conferir o app antes de empacotar. O AppImage Linux usa compressão normal para a abertura não ficar presa na descompressão.

O script `scripts/install-linux.sh` faz esses passos, copia o AppImage para `~/.local/bin` e cria o atalho `.desktop`.

```bash
./scripts/install-linux.sh
```

## Abrir o app

```bash
chmod +x "release/Guia do Exilado-"*.AppImage
"./release/Guia do Exilado-"*.AppImage
```

O AppImage não precisa de FUSE 2. No Wayland o app se reabre sozinho com `--ozone-platform=x11` (XWayland). O atalho do script já passa essa opção. É isso que faz o atalho global chegar com o jogo em foco.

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

- Atalhos globais com o jogo em foco, no Wayland, precisam de `--ozone-platform=x11` (XWayland instalado). Sem a opção, o app se reabre com ela. O atalho `.desktop` já a passa.
- Os painéis não se alinham à janela do jogo: caem no monitor que está sob o mouse.
- Em tela cheia o jogo prende o mouse. Com o cursor sobre um painel do Guia, o painel pega o teclado para o clique chegar; ao sair de cima dele, o teclado volta ao jogo.
- A atualização automática não baixa o AppImage. O botão abre a página de releases.
- Use o jogo em janela ou tela cheia sem bordas.

## Se algo falhar

O log de diagnóstico fica em `~/.config/guia-do-exilado/debug.log`. Falhas de rede do trade registram `preço: pedido falhou` com URL, código e se foi timeout. Procure estas linhas:

- `atalhos registrados` — a tecla foi aceita
- `atalho NÃO registrado` — outro programa está com a tecla, ou o Wayland não entregou o atalho
- `janela ativa` com `"jogo": true` — a janela do PoE2 foi reconhecida
- `tecla enviada` — Ctrl+C, o chat ou Esc foi mandado ao jogo
- `clipboard lido` — a área de transferência foi lida (`item: true` quando o texto parece um item)
- `log do jogo` — caminho do Client.txt
- `linux: X11 indisponível` — falta `DISPLAY` ou XWayland

---

## English

Short guide for Ubuntu (Wayland session, Path of Exile 2 through Steam/Proton). The app uses X11 or XWayland to see the game window and to send Ctrl+C, Ctrl+V and Enter. It does not read game memory.

### Install and build the AppImage

You need `git`, `curl`, `build-essential`, and `libx11-6`, which a desktop already has. Ctrl+C and Ctrl+V are XSendEvent key events sent to the window that has keyboard focus: a Ctrl KeyPress, the letter with the Ctrl mask, then the releases. XTest is not used, because on GNOME it opens the remote-control portal and pulls focus off the game. The `input` group is not required.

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

The AppImage is written to `release/` as `Guia do Exilado-<version>-linux.AppImage`. The unpacked folder `release/linux-unpacked/` is produced by the same `dist:linux` and starts faster, without AppImage mount. `dist:linux` already runs the build; the separate `npm run build` above is how you check the app before packaging. The Linux AppImage uses normal compression so startup is not stuck decompressing.

`scripts/install-linux.sh` runs these steps, copies the AppImage to `~/.local/bin`, and writes the `.desktop` launcher.

```bash
./scripts/install-linux.sh
```

### Run

```bash
chmod +x "release/Guia do Exilado-"*.AppImage
"./release/Guia do Exilado-"*.AppImage
```

The AppImage does not need FUSE 2. On Wayland the app reopens itself with `--ozone-platform=x11` (XWayland). The launcher from the script already passes that flag. That is what delivers global hotkeys while the game is focused.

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

- Global hotkeys while the game is focused on Wayland need `--ozone-platform=x11` (XWayland installed). Without the flag, the app reopens with it. The `.desktop` launcher already passes it.
- Panels are not aligned to the game window. They open on the monitor under the mouse.
- In fullscreen the game holds the mouse. While the cursor is over a Guide panel, that panel takes the keyboard so the click can land; when the cursor leaves, the keyboard goes back to the game.
- Automatic update does not download the AppImage. The button opens the releases page.
- Run the game in a window or borderless fullscreen.

### When something fails

The diagnostic log is `~/.config/guia-do-exilado/debug.log`. Trade network failures write `preço: pedido falhou` with the URL, code and whether it was a timeout. Look for:

- `atalhos registrados` — the hotkey was accepted
- `atalho NÃO registrado` — another program owns the key, or Wayland did not deliver it
- `janela ativa` with `"jogo": true` — the PoE2 window was recognized
- `tecla enviada` — Ctrl+C, chat or Esc was sent to the game
- `clipboard lido` — the clipboard was read (`item: true` when the text looks like an item)
- `log do jogo` — Client.txt path
- `linux: X11 indisponível` — missing `DISPLAY` or XWayland
