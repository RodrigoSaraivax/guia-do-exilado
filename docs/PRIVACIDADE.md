# Privacidade / Privacy

O Guia do Exilado não coleta nem envia dados pessoais. Não tem telemetria nem anúncios. O login no site de trade é opcional e serve apenas para o price-check e comparador do POB: o app não vê sua senha, a sessão fica só no seu computador e só é usada com o site oficial de trade.

## Com quem o app conversa

- **Site oficial do Path of Exile:** trade, preços, imagens dos itens e o placar público da guerra dos castelos (aba Castelos). O placar é consultado uma vez ao abrir o app (para mostrar ou esconder o botão),
  com a aba aberta e, se os avisos estiverem ligados e houver uma conta, a cada 5 minutos; nada é enviado além do nome da liga.
- **Site público de preços da comunidade:** preços da aba Economia e do price check.
- **Sites de builds:** só quando você importa ou segue uma build.
- **GitHub:** procurar e baixar atualizações (dá para desligar em Configurações → Versão).
- **Status da live:** a cada 3 minutos o app pergunta a um servidor de status se o canal está ao vivo. O pedido não leva nenhum dado seu.
- **Serviços do Discord (só se você usar a aba Serviços):** veja a seção abaixo.

## Aba Serviços (opcional)

Só acontece se você usar a aba Serviços. Ela fala com um servidor do projeto (na Cloudflare) e com o Discord.

- **Entrar com o Discord:** a página de login é do próprio Discord, aberta numa janela do app. Pedimos só o nome e a identificação da sua conta (permissão "identify"). O app não vê sua senha do Discord, e o servidor descarta o token do Discord logo depois de entrar.
- **O que vai para o servidor:** seu nome e identificação do Discord; os personagens e a conta do jogo (`Nome#1234`) que você declarar; seus anúncios, pedidos e avaliações. Quem só olha a lista não envia nada além da liga.
- **Por quê:** mostrar a lista, ligar os anúncios à sua conta, anotar os pedidos e evitar avaliações falsas.
- **O que fica guardado:** esses dados e uma versão embaralhada (hash) da chave de acesso do app, que vale 30 dias. A chave em si fica só no seu computador, num cookie criptografado do app.
- **O que nunca sai do seu PC:** dados da sua conta do Path of Exile (senha, POESESSID, cookies do site de trade), o log do jogo e arquivos do jogo.
- **Como apagar:** no servidor do Discord, use `/desligar` (apaga personagens, anúncios, pedidos, as avaliações que você fez e o login). As avaliações que outras pessoas deram para você ficam guardadas, para que sair e voltar não apague o histórico. Para sair no app, use Sair em Meu perfil, na aba Serviços (isso apaga a chave do seu computador e tira seus anúncios do ar).

---

Guia do Exilado does not collect or send personal data. No telemetry or ads. Signing in to the trade site is optional and is only used for the price check and the PoB comparator: the app never sees your password, and the session stays on your computer and is only used with the official trade site.

## Who the app talks to

- **Official Path of Exile site:** trade, prices, item images and the public castle war scoreboard (Castles tab).
- **Public community price site:** prices for the Economy tab and the price check.
- **Build sites:** only when you import or follow a build.
- **GitHub:** checking for and downloading updates (can be turned off in Settings → Version).
- **Live status:** every 3 minutes the app asks a status server whether the channel is live. The request carries none of your data.
- **Services sign-in with Discord (only if you use the Services tab):** see the section below.

## Services tab (optional)

This only happens if you use the Services tab. It talks to a server run by the project (on Cloudflare) and to Discord.

- **Signing in with Discord:** the login page is Discord's own, opened in an app window. We only ask for your account name and ID (the "identify" permission). The app never sees your Discord password, and the server discards the Discord token right after sign-in.
- **What goes to the server:** your Discord name and ID; the game characters and game account (`Name#1234`) you declare; your listings, requests and ratings. Someone who only looks at the list sends nothing beyond the league.
- **Why:** to show the list, to link listings to your account, to record requests and to prevent fake ratings.
- **What is stored:** that data, and a scrambled version (hash) of the app's access key, valid for 30 days. The key itself stays only on your computer, in an encrypted app cookie.
- **What never leaves your PC:** your Path of Exile account data (password, POESESSID, trade site cookies), the game log and game files.
- **How to delete:** on the Discord server, use `/desligar` (deletes your characters, listings, requests, the ratings you gave and your login). Ratings other people gave you are kept, so leaving and coming back does not erase your history. To sign out in the app, use Sign out under My profile, in the Services tab (this deletes the key from your computer and takes your listings down).
