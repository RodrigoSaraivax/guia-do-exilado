<p align="center"><img src=".github/imagens/banner.webp" alt="Guia do Exilado" width="820"></p>

<p align="center">Ferramenta gratuita para quem joga <b>Path of Exile 2</b>, em português e inglês.</p>

<p align="center"><b><a href="https://github.com/zahduk/guia-do-exilado/releases/latest">Baixar a última versão</a></b> · <a href="https://github.com/zahduk/guia-do-exilado/wiki">Como usar (Wiki)</a> · <a href="https://discord.gg/aby2dDHtgt">Discord</a> · <a href="#apoie-o-projeto">Apoie o projeto</a></p>

<p align="center"><img src=".github/imagens/campanha.jpg" alt="Aba Campanha do Guia do Exilado" width="900"></p>


> Na primeira vez, o Windows pode avisar "aplicativo não reconhecido". Clique em **Mais informações → Executar assim mesmo**. Isso acontece porque o aplicativo ainda não tem certificado de assinatura.

## Pra que serve?

- **Campanha:** passo a passo dos atos que avança sozinho, com cronômetro, tempos por ato e bônus permanentes de cada área.
- **HUD:** o passo atual por cima do jogo, com dicas do vendedor e recompensas de chefes.
- **Layouts das áreas (Alt+L):** o mapa da área atual por cima do jogo.
- **Build do guia (Alt+B):** escolha uma build (Path of Building, poe.ninja, Maxroll, Mobalytics...) e veja no jogo o que usar em cada fase, com aviso quando chegar numa fase nova.
- **Price check (Ctrl+D):** anúncios do trade com os filtros já montados.
- **Comparar item (Ctrl+Shift+C):** diz se o item melhora a sua build do Path of Building 2.
- **Upgrader:** procura no trade itens que melhoram a sua build.
- **Regex (F6):** buscas prontas para vendedor e baú (itens, waystones, tablets, relics e bases), com favoritas e salvas.
- **Mapas:** marca as waystones perigosas ou boas para farm.
- **Filtro de itens:** ajusta e atualiza o seu filtro sem sair do app.
- **Preços no baú (F7):** valor do poe.ninja em cima de cada espaço.
- **Árvore da build (Alt+T):** mostra por cima do jogo o que pegar, manter e tirar.
- **Gemas e runas (F9):** grupos de gemas da build e recompensas das runas.
- **Instill:** as passivas que dá para fazer com suas emoções.
- **Craft:** simulador para testar currencies, essences e omens sem gastar nada (BETA).
- **Guias e Builds:** guias curtos e builds de criadores.
- **Economia:** preços do poe.ninja.
- **Castelos:** mapa da guerra das facções, melhor alvo para atacar e aviso quando um castelo seu é atacado.
- **Serviços:** anuncie e contrate serviços e vendas dentro do jogo, com login do Discord.
- **Ferramentas:** macros de chat (F3), esconderijo (F5), alarmes e notas.

## Telas

<table>
  <tr>
    <td width="50%"><img src=".github/imagens/price-check.jpg" alt="Price check (Ctrl+D)"><p align="center">Price check (Ctrl+D)</p></td>
    <td width="50%"><img src=".github/imagens/upgrader.jpg" alt="Upgrader"><p align="center">Upgrader</p></td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/imagens/regex-mapas.jpg" alt="Regex de mapas"><p align="center">Regex de mapas</p></td>
    <td width="50%"><img src=".github/imagens/guias.jpg" alt="Guias"><p align="center">Guias</p></td>
  </tr>
</table>

## FAQ

**Vai lagar o jogo?** Não. Quase não usa processador.

**Corro risco de ban?** O mesmo de qualquer overlay: uma ação por tecla, sem ler a tela e sem mexer na memória do jogo. Detalhes em [SEGURANCA.md](docs/SEGURANCA.md) e [PRIVACIDADE.md](docs/PRIVACIDADE.md).

**Vai ter para o PoE 1?** Sim, mas por enquanto o foco é o PoE 2.

## Apoie o projeto

O Guia do Exilado é e sempre vai ser gratuito, sem anúncios. Se ele te ajuda e você quiser apoiar, qualquer valor ajuda a manter o projeto andando.

**[Doar pelo LivePix](https://livepix.gg/zahduk)**

## Para desenvolvedores

Requisitos: Node.js 22+.

    npm install
    npm run dev     # app com recarga
    npm run dist    # gera instalador e portátil em release/

No Linux o guia de instalação, o AppImage (`npm run dist:linux`) e os limites (Wayland, atalhos, filtro no Proton) estão em [docs/LINUX.md](docs/LINUX.md). O script `scripts/install-linux.sh` gera o AppImage e o atalho `.desktop`.

## Licença

MIT ([LICENSE](LICENSE)). Licenças de terceiros: [NOTICE.md](NOTICE.md).
Path of Exile é marca da Grinding Gear Games; este projeto não é afiliado à GGG.

---

## English

Free companion app for **Path of Exile 2**, in English and Portuguese.

**[Download the latest version](https://github.com/zahduk/guia-do-exilado/releases/latest)** · [How to use (Wiki)](https://github.com/zahduk/guia-do-exilado/wiki) · [Discord](https://discord.gg/aby2dDHtgt)

- **Campaign:** step-by-step acts that advance as you play, with timer, per-act times and each area's permanent bonuses.
- **HUD:** the current step over the game, with vendor tips and boss rewards.
- **Area layouts (Alt+L):** the current area's map over the game.
- **Guide build (Alt+B):** pick a build (Path of Building, poe.ninja, Maxroll, Mobalytics...) and see in game what to use at each stage, with a heads-up when you reach a new one.
- **Price check (Ctrl+D):** trade listings with the filters already set.
- **Compare item (Ctrl+Shift+C):** tells whether an item upgrades your Path of Building 2 build.
- **Upgrader:** searches the trade for items that upgrade your build.
- **Regex (F6):** ready-made vendor and stash searches (items, waystones, tablets, relics and bases), with favourites and saved ones.
- **Maps:** flags dangerous or good-to-farm waystones.
- **Item filter:** tweaks and updates your filter without leaving the app.
- **Stash prices (F7):** poe.ninja value over each slot.
- **Build tree (Alt+T):** shows over the game what to take, keep and remove.
- **Gems and runes (F9):** your build's gem groups and rune rewards.
- **Instill:** the passives your emotions can buy.
- **Craft:** simulator to try currencies, essences and omens for free (BETA).
- **Guides and Builds:** short guides and creators' builds.
- **Economy:** poe.ninja prices.
- **Tools:** chat macros (F3), hideout (F5), alarms, notes and trades.

Follows GGG's rules: one action per key, no screen reading, no memory access.

**Linux:** install steps, the AppImage (`npm run dist:linux`) and the limits (Wayland hotkeys, Proton loot filter) are in [docs/LINUX.md](docs/LINUX.md). `scripts/install-linux.sh` builds the AppImage and a `.desktop` launcher.

**Support the project:** the app is free and always will be. If it helps you, you can chip in on [LivePix](https://livepix.gg/zahduk).

MIT license.
