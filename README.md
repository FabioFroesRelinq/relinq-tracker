# Relinq Tracker

Sistema próprio de rastreamento de funil (visita → clique → conversão) para
as LPs e funis da Relinq, com painel em tempo real para o time de
marketing. Um único snippet (`tracker.js`) detecta sozinho a maior parte
dos eventos importantes — sem precisar marcar nada manualmente no HTML de
cada página.

**Produção:** painel hospedado na Vercel, banco MySQL na Hostinger (via
MySQL remoto). Deploy automático: todo `git push` na branch `main` gera
uma nova publicação.

---

## Como rodar localmente

1. Instalar dependências:
   ```
   npm install
   ```

2. Criar o banco de dados (rode os três arquivos, na ordem, se for um
   banco novo — se já tiver rodado os anteriores antes, só falta o mais
   recente):
   ```
   mysql -u root -p < db/schema.sql
   mysql -u root -p relinq_tracker_db < db/migration-2.sql
   mysql -u root -p relinq_tracker_db < db/migration-3.sql
   mysql -u root -p relinq_tracker_db < db/migration-4.sql   # cor das LPs (opcional)
   mysql -u root -p relinq_tracker_db < db/migration-5.sql   # geografia dos visitantes (opcional)
   mysql -u root -p relinq_tracker_db < db/migration-6.sql   # perfil da LP: meta e eventos esperados (opcional)
   mysql -u root -p relinq_tracker_db < db/migration-7.sql   # aba Clientes: dados do formulário de cadastro (opcional)
   mysql -u root -p relinq_tracker_db < db/migration-8.sql   # aba Onboarding: respostas estruturadas de fluxos internos (opcional)
   mysql -u root -p relinq_tracker_db < db/migration-9.sql   # torna visitor_id único em "clientes" (opcional, mas recomendado com /api/lead-checkout em várias etapas)
   mysql -u root -p relinq_tracker_db < db/migration-10.sql  # origem do visitante (opcional)
   mysql -u root -p relinq_tracker_db < db/migration-11.sql  # aba Clarity: coletas da API do Microsoft Clarity (opcional)
   mysql -u root -p relinq_tracker_db < db/migration-12.sql  # liga o visitante do tracker ao do GTM (opcional, só pra sites com GTM)
   mysql -u root -p relinq_tracker_db < db/migration-13.sql  # aba VSL: pitch, valor da conversão e metas de cada VSL (opcional)
   mysql -u root -p relinq_tracker_db < db/migration-14.sql  # Painel por LP: resumo diário escrito pelo Claude (opcional)
   mysql -u root -p relinq_tracker_db < db/migration-15.sql  # aba Anúncios: anúncios da Meta (opcional)
   mysql -u root -p relinq_tracker_db < db/migration-16.sql  # login individual: usuários, sessões e auditoria (OBRIGATÓRIA)
   mysql -u root -p relinq_tracker_db < db/migration-17.sql  # campanhas da Meta vinculadas a LPs e VSLs (opcional)
   ```
   Na Hostinger (via phpMyAdmin), é o mesmo conteúdo, só sem os comandos
   `CREATE DATABASE`/`USE` — cole direto com o banco certo já selecionado.

3. Copiar `.env.example` para `.env.local` e preencher:
   ```
   cp .env.example .env.local
   ```
   Além dos dados do MySQL (`DB_HOST`, `DB_PORT`, `DB_USER`,
   `DB_PASSWORD`, `DB_NAME`), preencha também:
   - `SESSION_SECRET` — uma string aleatória grande, gerada com
     `openssl rand -hex 32`
   - `PAINEL_USER` / `PAINEL_PASSWORD` — só pro **primeiro acesso** (criar o
     primeiro administrador num banco sem usuários; ver "Login e usuários")

4. Rodar o projeto:
   ```
   npm run dev
   ```

5. Acessar `http://localhost:3000` — pede login (num banco novo, a tela de
   login abre no "Primeiro acesso"), depois abre o painel principal. `/sites` cadastra LPs novas. `/visao-geral` compara todas
   as LPs lado a lado.

---

## Como adicionar uma LP nova

1. No painel, vá em **"+ Cadastrar LP"** e registre o nome (e domínio,
   opcional). Isso gera um `slug` único (ex: `relinq-beauty`). Se a mesma LP
   roda em mais de um endereço, ponha todos no campo **Domínio**, separados
   por vírgula (ex: `app.relinqbeauty.com.br, app.relinq.com.br`): vale pro
   Clarity, pra origem das visitas e pros eventos do GTM.

2. Cole essa única linha antes do `</body>` da LP:
   ```html
   <script src="https://SEU-DOMINIO/tracker.js" data-site="relinq-beauty"></script>
   ```

**Só isso.** Nenhum outro código é necessário — o script sozinho já
captura visita, UTMs, cliques, vídeo e mais (ver seções abaixo). A LP
aparece no painel assim que o primeiro evento chegar.

---

## O que é automático (zero código extra na LP)

Assim que o snippet acima está instalado, o tracker já captura sozinho:

- **Visita** — com os parâmetros UTM da URL (`utm_source`, `utm_medium`,
  `utm_campaign`, `utm_content`, `utm_term`)
- **Visitante único** — um ID anônimo salvo no navegador (`localStorage`),
  então recarregar a página não conta como visitante novo
- **Dispositivo** — celular, tablet ou computador (apps nativos iOS/Android
  entram à parte, ver seção "Apps nativos" mais abaixo)
- **Profundidade de rolagem** — marcos de 25%, 50%, 75% e 100%
- **Tempo na página** — segundos até a pessoa sair ou trocar de aba
- **Taxa de rejeição** — % de visitantes que só viram a página e não
  clicaram em nada nem converteram

### Cliques em CTAs — detectados sozinhos

Qualquer `<a>` ou `<button>` que aponte pra um destino conhecido (WhatsApp,
`tel:`, `mailto:`, App Store, Google Play, Instagram, Facebook, LinkedIn,
TikTok) ou cuja classe CSS contenha `cta`, `btn`, `button` ou `pricing` já
é trackeado automaticamente — sem precisar de `onclick` nem de nenhuma
marcação. O nome do evento é escolhido sozinho (ex: `clique_whatsapp`,
`clique_app_store`); pra outros botões, usa um nome derivado do texto do
botão (ex: `clique_cta_comecar_agora`).

**Qual botão específico foi clicado** (ex: qual plano — Grátis, Essential,
Pro) também é detectado automaticamente: o tracker sobe pelos elementos-pai
a partir do botão clicado e usa o título (`h1`–`h6`) do card mais próximo
como "rótulo" — sem separar da contagem agregada do tipo de evento. Se por
algum motivo a detecção pegar o título errado, dá pra forçar manualmente
com `data-plano="Nome"` num elemento em volta do botão, mas isso raramente
é necessário.

### Vídeo — YouTube e `<video>` nativo, ambos automáticos

- **YouTube:** qualquer iframe do YouTube na página é detectado sozinho —
  mesmo que só seja criado depois (facades que carregam o player ao
  clicar). Dispara `video_play`, `video_progress` (a cada 10%),
  `video_pause` e `video_complete`.
- **`<video>` nativo (VSL hospedada na própria LP):** precisa de uma linha
  a mais, conectando o tracker ao elemento:
  ```html
  <video id="vsl" src="video-vendas.mp4" controls></video>
  <script src="https://SEU-DOMINIO/tracker.js" data-site="relinq-beauty"></script>
  <script>
    relinqTrackVideo(document.getElementById('vsl'), 'vsl-principal');
  </script>
  ```
  Se a LP tiver mais de um vídeo nativo, chama `relinqTrackVideo` de novo
  pra cada um, com um `video_id` diferente.

  **VSL que começa com prévia sem som** (toca muda em loop e só "começa de
  verdade" quando a pessoa clica pra ouvir): passe `{ somenteComSom: true }`.
  Sem isso, todo visitante conta como play e a prévia em loop passa por
  todos os marcos, falseando a retenção. Com a opção, o play é contado
  quando o vídeo toca com som pela primeira vez, e progresso, pausa e fim
  só contam com som:
  ```html
  <script>
    relinqTrackVideo(document.getElementById('vsl'), 'vsl-principal', { somenteComSom: true });
  </script>
  ```

No painel, cada vídeo (YouTube ou nativo) aparece junto, com total de
plays, taxa de conclusão, duração média assistida e a curva de retenção
por marco de 10%.

Além disso, o `video_play` leva a duração do vídeo em segundos (`valor`) e,
quando a pessoa sai da página ou troca de aba, o tracker manda
`video_assistido` com o segundo mais longe que ela alcançou. É isso que dá
a retenção exata da aba VSL (abaixo). Plays registrados por um tracker.js
antigo continuam valendo, só que medidos pelos marcos de 10%.

### Aba VSL (`/vsl`): continuar ou não com o tráfego

Uma tela por VSL (um vídeo dentro de uma LP; o seletor do topo lista as
que tiveram play no período), com tudo o que decide se o tráfego vale a
pena:

- **Veredito**: informe o investimento em anúncio do período e o painel
  calcula custo por conversão, receita, ROAS e resultado, e diz se é pra
  manter, otimizar ou parar. O investimento fica salvo só no navegador,
  por VSL e período.
- **Funil**: visitou → deu play → chegou no pitch → clicou no CTA →
  converteu, cada etapa comparada com a meta e com o maior gargalo
  apontado (e o que costuma resolver).
- **Curva de retenção**: % de quem deu play que ainda assistia em cada
  ponto do vídeo, com a linha do pitch e os trechos onde mais gente sai.
- **Conversão por quanto assistiu**: mostra se quem chega na oferta compra
  mais do que quem sai antes.
- **Por origem do tráfego**: fonte, campanha (`utm_campaign`), criativo
  (`utm_content`) e dispositivo, cada um com taxa de play, retenção no
  pitch, cliques e conversões. Com o investimento de cada linha, mostra
  CPA, ROAS e se aquela campanha ou criativo se paga.
- **Dia a dia**: cada pessoa conta no dia da primeira visita.

Em **Configurar VSL** (precisa da `migration-13.sql`) informe o momento do
pitch (ex: `14:32`), o valor de cada conversão em R$, qual clique é o CTA,
qual evento é a conversão e as metas de cada etapa. As metas padrão (play
50%, pitch 20%, CTA 10%, conversão do clique 20%, ROAS 1) são só ponto de
partida: troque pelos números das VSLs que já deram certo. A conversão é
procurada em qualquer LP nossa (ex: checkout em outro domínio) para as
pessoas que visitaram a VSL.

---

## Eventos manuais (quando o automático não é suficiente)

Pra marcar algo que o automático não cobre, chame `relinqTrack` direto no
HTML ou JS da própria LP:

```html
<button onclick="relinqTrack('conversao')">Finalizar compra</button>
```

Ou de dentro de um handler JS:
```js
document.getElementById('form-cadastro').addEventListener('submit', function () {
  relinqTrack('conversao');
});
```

### Convenções de nome — importantes pro painel entender o evento

- **`clique_algumacoisa`** — qualquer evento começando com `clique_` vira
  um tipo de clique separado na seção "Cliques por tipo". Normalmente nem
  precisa disparar manual, já que a maioria já é auto-detectada.
- **`conversao`** — reserve **só pra venda de verdade** (pagamento
  confirmado, cadastro pago concluído). É o que calcula a "taxa de
  conversão" nos cards do topo.
- **`quiz_finalizado`** (ou nome parecido) — pra marcos do meio do funil
  que não são a venda em si (ex: quiz respondido até o fim, lead
  capturado). Aparece como um card separado no painel ("Quizzes
  finalizados") quando presente, sem misturar com a conversão real. É
  também o evento que marca a conclusão de um onboarding (ver abaixo).

---

## Onboarding/quiz de várias telas dentro do próprio app

Pra fluxos de várias telas **dentro do próprio app** (sem troca de página
entre elas — ex: um wizard de configuração em React), o `clique_` e o
`tempo_pagina` automáticos não ajudam, porque só existe uma "página" pro
tracker ver. Pra esses casos, chame `relinqTrackPasso` a cada troca de
etapa:

```js
relinqTrackPasso('onboard_servicos', {
  valor: 14,                                    // segundos gastos nessa etapa (opcional)
  rotulo: 'Corte feminino, Hidratação',          // resposta curta, pra quebra no painel (opcional)
  respostas: { selecionados: ['Corte feminino', 'Hidratação'] }, // resposta estruturada (opcional)
});

// ao concluir o fluxo inteiro:
relinqTrack('quiz_finalizado');
```

- **`onboard_algumacoisa`** — qualquer evento começando com `onboard_`
  vira uma etapa do funil na tela `/onboarding`, automaticamente. As telas
  do app da Relinq Beauty saem na **ordem real do app** (lista em
  `lib/onboardingTelas.js`); etapas com nome próprio, de outros onboards,
  vêm depois, pela posição média em que aparecem na sequência de cada
  pessoa (ver "Ordem das telas e onde a pessoa parou").
- **`valor`** — segundos gastos naquela etapa, do mesmo jeito que já é
  usado em `tempo_pagina`/`video_pause`. Vira o "tempo médio" mostrado no
  funil.
- **`rotulo`** — resposta curta (ex: qual opção única foi escolhida),
  igual ao rótulo de clique — aparece quebrado por opção no painel.
- **`respostas`** — qualquer objeto/array serializável em JSON, pra
  respostas ricas demais pra caber num rótulo curto (múltipla seleção,
  preço e duração por serviço, horário de atendimento por dia da semana
  etc.). Fica guardado à parte, na tabela `onboarding_respostas`
  (`db/migration-8.sql`), e não afeta a contagem do funil. Sem essa
  migration, o resto continua funcionando normalmente — só o conteúdo
  detalhado das respostas fica de fora.
- **Conclusão do fluxo** — dispare `relinqTrack('quiz_finalizado')` (a
  mesma convenção já usada pra marcos do meio do funil). É o que a tela
  `/onboarding` usa pra calcular "concluíram" e a taxa de conclusão, e
  pra decidir quem "abandonou" (teve algum passo, mas nunca chegou nesse
  evento).

### Dados de quem se cadastra no onboarding (aba Jornada)

Quando a conta nasce dentro do próprio onboarding, o app não precisa mandar
nada a mais: o `tracker.js` **lê os campos do cadastro direto da tela** e
dispara o evento `dados_cadastro` com `respostas: { negocio, email, celular,
nome_responsavel }`. Funciona só pro site `relinq-onboarding` (outro site liga
com `data-capturar-cadastro="true"` na tag do script) e chega no app sozinho,
pelo próprio script — sem deploy do lado do app.

- **O que é lido** — só campos que identificam quem se cadastra, reconhecidos
  pelo atributo `autocomplete` que o app já usa: `organization` (negócio),
  `email`, `tel` (celular, com o código do país escolhido no seletor, ex:
  `+5511999999999`) e `name` (nome de quem atende sozinha).
- **O que NÃO é lido** — a senha, nunca; e qualquer outro campo (preço,
  duração, busca de contatos, e os dados da **cliente** do primeiro
  agendamento, que são dado de terceiros). O celular só é lido na tela que
  também tem o campo de e-mail, justamente pra não confundir com o WhatsApp
  da cliente.
- **Quando dispara** — assim que o campo é preenchido (ao sair dele, ao clicar
  em qualquer botão, numa pausa na digitação ou ao fechar a aba), e só quando
  o valor mudou. Então quem preenche e desiste também aparece. O evento **não**
  começa com `onboard_`, de propósito: não vira etapa do funil nem mexe na
  contagem de abandono.
- **Onde aparece** — na Jornada do visitante, num card **Cadastro** acima da
  linha do tempo (o valor mais recente de cada campo). A busca da Jornada
  também acha a pessoa por e-mail, nome do negócio ou celular. Se o mesmo
  visitante também estiver na aba Clientes (`/api/lead-checkout`), o que
  faltar no card vem de lá (cupom, plano, ciclo). Usa `onboarding_respostas`
  (`db/migration-8.sql`).

### Lista de clientes na Jornada

A aba **Jornada** abre já com a lista de todo mundo que tem **pelo menos nome e
celular**, sem precisar buscar (`GET /api/jornada?lista=1`). Une duas fontes
por visitante: o cadastro lido da tela do onboarding (`dados_cadastro`) e a aba
Clientes (`/api/lead-checkout`) — o que faltar numa vem da outra, e o
onboarding tem prioridade. "Nome" é o do negócio, o de quem atende ou o da aba
Clientes; o celular precisa de pelo menos 8 dígitos. Quem tem só um dos dois
não entra na lista (continua acessível pela busca). Os mais recentes aparecem
primeiro, 50 por vez ("Carregar mais"), com um filtro por nome, celular ou
e-mail e, em cada linha, o plano (Free/pago, quando a pessoa finalizou) e o
link pra jornada completa.

### Telas do fluxo e o desfecho (dez/2026)

O fluxo atual tem 8 telas: boas-vindas, área de atuação, objetivos, como
conheceu, serviços e preços, negócio e horários, criação da conta (quem já tem
conta pula) e montagem da agenda. O app dispara sozinho o `onboard_*` de
**todas** elas (`onboard_boas_vindas`, `onboard_area_atuacao`,
`onboard_objetivos`, `onboard_como_conheceu`, `onboard_precos_duracao`,
`onboard_resultado`, `onboard_conta`, `onboard_montagem`) e termina com
`quiz_finalizado` — que é a **conclusão do cadastro** (meta "Conclusão de
cadastro" da LP). A escolha do plano saiu do onboarding: quem chegou do site
com um plano escolhido é mandado pro `/payment` depois do fim.

O pagamento não faz mais parte do fluxo, e o tracker não registra plano nem
pagamento do onboarding. O que o app não diz é só **qual tela a pessoa
abriu**: o `tracker.js` lê do rascunho que o app guarda no navegador
(`localStorage` `relinq:onboarding:draft:v2`, campo `stepId`) e manda
`tela_onboarding` (só leitura; se o formato mudar, o registro das telas
abertas só para, nada quebra).

Dados do fluxo anterior (até dez/2026: identificação, modo de trabalho,
contatos, primeiro agendamento, escolha e pagamento do plano) continuam com
nome no funil e na Jornada — as telas que só existiam nele aparecem marcadas
"(fluxo antigo)", depois das atuais. O card **Plano** da Jornada ("Continuou
no plano Free" / "Pagou — ...") só aparece pra quem fez o fluxo antigo.

### Ordem das telas e onde a pessoa parou

O funil seguia a quantidade de visitantes de cada etapa, o que embaralha com
empate ou etapa pulada; e o abandono era atribuído ao **último evento
enviado** — que marca uma tela *concluída*, então a pessoa na verdade estava
na tela seguinte. Agora:

- **Ordem** — fixa, a do app (`lib/onboardingTelas.js`).
- **Telas abertas** — o `tracker.js` manda `tela_onboarding` (rótulo = id da
  tela, valor = sequência que só cresce) toda vez que a pessoa abre uma tela,
  inclusive ao voltar. A **última tela aberta** de quem não finalizou é onde
  ela parou. A sequência (e não o horário, que tem resolução de 1 segundo)
  decide qual foi a última, mesmo se os envios chegarem fora de ordem.
- **Chegaram / pararam aqui** — por etapa, e a % de abandono é sobre quem
  chegou na tela (não sobre quem a concluiu). Na Jornada, "parou aqui" marca
  a última tela aberta.
- **Dados antigos** (de antes do `tela_onboarding`) não têm esse registro: a
  saída é *estimada* como a tela seguinte à última concluída, e a lista de
  abandonos avisa "estimada".

Se o app ganhar, perder ou reordenar uma tela, ajuste `lib/onboardingTelas.js`.
Se o app mudar a chave do rascunho no navegador, ajuste `CHAVE_RASCUNHO` no
`tracker.js` (sem ela, o registro das telas abertas para).

### Comparando com outro onboard

Quando existe mais de um fluxo de onboarding cadastrado (cada um como uma
LP/site diferente), com um onboard específico selecionado no topo da tela
`/onboarding` (não "Todas as LPs"), aparece um seletor **"Comparar com
outro onboarding..."** ao lado do título da seção "Funil de etapas". Ao
escolher o segundo onboard ali, essa seção passa a mostrar os KPIs dos dois
lado a lado e o funil comparado **por posição da etapa** ("Tela 01", "Tela
02"...) em vez do nome técnico do evento — assim dá pra comparar "a 1ª tela
do onboard A" com "a 1ª tela do onboard B" mesmo que o conteúdo de cada uma
seja completamente diferente entre os fluxos. O resto da tela (KPIs gerais,
respostas, abandonos) continua sempre sobre o onboard escolhido no seletor
do topo.

---

## Ferramentas de terceiros (quiz builders, checkout, etc.)

Quando a LP não é código seu — só uma ferramenta com um campo tipo
"Head", "Pixel" ou "Scripts customizados" (ex: **InLead**, Typeform,
checkouts prontos) — dois recursos cobrem o funil sem precisar de código:

1. **Cliques continuam sendo auto-detectados** normalmente, contanto que
   os botões da ferramenta sejam `<a>` ou `<button>` (praticamente sempre
   são).

2. **Evento automático por parâmetro de URL** — pra marcar uma etapa
   específica (ex: quiz finalizado, lead capturado) numa página de
   destino que a própria ferramenta permite configurar (ex: a "página de
   obrigado" depois do formulário), configure essa URL de destino com:
   ```
   https://sua-pagina-de-obrigado.com/?relinq_evento=quiz_finalizado
   ```
   O tracker detecta esse parâmetro sozinho ao carregar a página e
   dispara o evento — zero código na ferramenta. Aceita também
   `&relinq_rotulo=algo`, se quiser rotular esse evento específico.

**Instalando na InLead:** abra o funil → aba **Configurações** →
**Pixel/Scripts** → cole a tag do tracker no campo **Head** → **Concluído**
→ **Publicar**.

### Funil da InLead na aba Onboarding (`data-inlead="on"`)

Com `data-inlead="on"` na tag, cada etapa do funil da InLead vira uma linha
do funil da aba **Onboarding**: quantos chegaram em cada etapa, quantos
concluíram, tempo médio, onde cada pessoa parou e taxa de conclusão.

```html
<script src="https://SEU-DOMINIO/tracker.js" data-site="relinq-sales-form" data-inlead="on" data-capturar-cadastro="true"></script>
```

Como funciona: a InLead empurra `{event: "StepView", stepIndex, stepName}`
no dataLayer a cada etapa aberta, e o tracker transforma isso em:

- `tela_onboarding` a cada etapa aberta (rótulo = evento da etapa). É o que
  diz quantos chegaram e **onde a pessoa parou**;
- `onboard_NN_nome_da_etapa` quando a pessoa **avança**, marcando a etapa
  anterior como concluída (valor = segundos nela). Ex: a etapa 3, "Qual o
  tamanho do seu time?", vira `onboard_03_qual_o_tamanho_do_seu_time`. O
  número vem da posição da etapa no funil, então a ordem fica certa mesmo
  com etapas puladas.

**A conclusão (o lead) não sai do tracker.** Ela vem do `generate_lead` do
GTM, o mesmo evento que vai pra Meta, traduzido pra `quiz_finalizado`
(`GTM_MAPA_EVENTOS`). Pra cair no funil certo, a LP do funil precisa estar
cadastrada em `/sites` com o domínio dela (ex: `form.relinqsales.com.br`) e
estar em `GTM_SITES_PERMITIDOS`. Ver "Sites que usam GTM".

**Cadastro de quem preenche (`data-capturar-cadastro="true"`).** A InLead
manda em `content` tudo o que a pessoa respondeu até ali. O tracker tira
dali **só** o que identifica quem preenche e manda como `dados_cadastro`,
o mesmo evento do onboarding do app. Isso alimenta o card **Cadastro** e a
**lista de pessoas** da Jornada (busca por e-mail, nome ou celular). O
campo é reconhecido pelo nome que ele tem no funil:

| No painel | Campo da InLead |
|---|---|
| `email` | qualquer resposta com formato de e-mail |
| `celular` | nome com `tel`, `fone`, `phone`, `cel`, `whats` ou `zap`; vira `+55DDDNÚMERO` (com `+`, mantém o país digitado) |
| `nome_responsavel` | nome com `nome` ou `name` (sem ser de empresa) |
| `negocio` | nome com `empresa`, `negocio`, `company`, `loja`, `fantasia` ou `razao` |

- O dado é enviado assim que aparece preenchido (na etapa seguinte), não
  só no envio do formulário. Então **quem preenche e desiste antes do fim
  também fica registrado**.
- As outras respostas do quiz não são enviadas.
- Se o funil usar um nome de campo fora dessa lista, o dado não é
  capturado. Renomeie o campo na InLead (ex: `whatsapp`, `email`, `nome`).
- Sem `data-capturar-cadastro="true"`, nada do `content` é lido.

Com o modo ligado:
- o resto do dataLayer não é copiado (sem `quiz_stepview`, `quiz_formsubmit`);
- **renomear uma etapa** na InLead cria uma linha nova no funil a partir
  dali (o nome faz parte do evento).

Sem o atributo, as outras LPs da InLead continuam com a cópia genérica de
sempre (`quiz_*`).

---

## Destino compartilhado por LPs diferentes (ex: um checkout único)

Quando duas ou mais LPs mandam tráfego pro mesmo destino externo (ex: um
único checkout que recebe pedidos vindas de LPs diferentes), dá pra
registrar a conversão na LP certa mesmo sem instalar um `<script>` por LP
nesse destino: o parâmetro `?relinq_site=slug-da-lp` na URL decide de qual
LP é o evento, e tem prioridade sobre o `data-site` fixo do `<script>`.

1. Cada LP inclui esse parâmetro no próprio link de saída pro destino
   compartilhado (ex: `https://checkout.com/pagar?relinq_site=relinq-beauty`),
   do mesmo jeito que o tracker já inclui `?relinq_visitor=...` sozinho
   hoje em qualquer link pra outro domínio.
2. O destino só precisa **repassar esse parâmetro adiante** (junto com o
   `relinq_visitor`) até a página final, tipicamente a de "pagamento
   aprovado" — isso depende do sistema de checkout conseguir carregar
   esses parâmetros da URL de entrada até a URL de saída; se ele não fizer
   isso sozinho, precisa de um ajuste no código do checkout pra guardar
   os parâmetros recebidos e devolvê-los na URL de redirecionamento final.
3. Nessa página final, instala o `tracker.js` (sem `data-site`, já que
   quem decide é o `relinq_site` da URL) com `?relinq_evento=conversao`
   também na URL — o evento dispara sozinho ao carregar, já atribuído à
   LP certa.

---

## Sites que usam GTM (Relinq Sales): GTM e tracker em paralelo

Nos sites que já têm GTM, os dois rodam juntos, **cada um com a sua
parte**, sem um atrapalhar o outro e sem nada contado duas vezes:

| Quem | O que manda pro painel |
|---|---|
| `tracker.js` | Navegação: visita, origem, localização, rolagem, tempo na página, cliques em CTA, vídeo, WhatsApp, Clarity |
| GTM server-side | O que só ele vê: lead, compra (e o que mais estiver em `GTM_EVENTOS_PERMITIDOS`) |

**O tracker não interfere no GTM nem na Meta.** O tracker não manda nada
pra Meta. Com `data-datalayer="off"`, ele também não toca no `dataLayer`:
o GTM recebe exatamente o que recebia antes, e o que vai pra Meta não muda.
Ele só **lê** o cookie `_ga` (ver "Mesma pessoa" abaixo). Se a página já
carrega o Clarity, o tracker não carrega outro.

**O GTM não interfere no tracker.** A tag que manda pro painel é uma tag
separada, sem "fire before/after" com a da Meta. Se o painel falhar, o
envio pra Meta segue normal.

### Instalação do tracker nesses sites

```html
<script src="https://SEU-DOMINIO/tracker.js" data-site="relinq-sales" data-datalayer="off"></script>
```

O `data-datalayer="off"` é obrigatório nesses sites. Sem ele, o tracker
copia todo evento do `dataLayer` como `quiz_*` (a "ponte" usada em quiz
builders como a InLead), e um `generate_lead` chegaria duas vezes: uma
pelo navegador e outra pelo GTM.

### Sem duplicar

- **Evento que o tracker já mede é descartado** quando vem do GTM, mesmo
  que esteja na allowlist: `page_view`, `scroll`, `user_engagement`,
  `click` e `video_*` do GA4, e qualquer tradução que dê `visita`,
  `scroll_profundidade`, `tempo_pagina`, `clique_*`, `video_*` ou
  `whatsapp_*` (ver `lib/gtm.js`).
- **Conversão:** nesses sites, ela vem do GTM (`purchase` vira
  `conversao`). Não marque `conversao` também pelo tracker
  (`relinqTrack('conversao')` ou `?relinq_evento=conversao`) nas páginas
  da Sales, senão a venda conta duas vezes.

### Mesma pessoa no tracker e no GTM

O GTM identifica o visitante pelo `Client ID` do GA4; o tracker, pelo ID
dele. O tracker lê o Client ID do cookie `_ga` e manda junto dos eventos
dele. O `/api/track` guarda o par (tabela `visitante_ga`,
`db/migration-12.sql`) e grava o lead/compra do GTM **na jornada da mesma
pessoa** que visitou.

- Precisa da `db/migration-12.sql`. Sem ela, nada quebra: os eventos do
  GTM só ficam com o Client ID como visitante, fora da jornada.
- O cookie `_ga` costuma ser criado depois da visita, então o par é
  gravado no próximo evento do tracker (rolagem, clique, tempo na
  página). Quem chega e já vira lead sem nenhum outro evento fica com o
  Client ID.
- Se o GA4 usar Client ID gerenciado pelo servidor (FPID, cookie que o
  navegador não lê), o par não é formado. Nesse caso, a mesma limitação
  acima vale pra todos.

### Evento do GTM vai pra LP do domínio

A tag do GTM manda sempre `"site": "relinq-sales"`, mas o mesmo container
recebe eventos de outros domínios (ex: o funil da InLead em
`form.relinqsales.com.br`). Se a página do evento tiver **exatamente** o
domínio cadastrado de outra LP em `/sites`, o evento vai pra essa LP. Assim,
o lead do funil cai no funil (e no mesmo visitante) que o tracker registrou
lá. Só domínio idêntico conta: `relinqsales.com.br` não pega
`form.relinqsales.com.br`. A LP final também precisa estar em
`GTM_SITES_PERMITIDOS`, senão o evento é descartado (204).

### 1. Variáveis de ambiente (ver `.env.example`)

- `GTM_SERVER_SECRET`: segredo compartilhado com a tag do GTM. Gere com
  `openssl rand -hex 32`. Sem essa variável, o endpoint não reconhece
  nenhuma requisição como vinda do GTM.
- `GTM_SITES_PERMITIDOS`: slugs de site aceitos (ex:
  `relinq-sales,relinq-sales-form`), incluindo as LPs escolhidas pelo
  domínio (ver acima). O site também precisa estar cadastrado em `/sites`,
  senão a resposta é `404`.
- `GTM_EVENTOS_PERMITIDOS`: nomes de evento **do GA4** aceitos (ex:
  `generate_lead,purchase`). Como o trigger manda **todo** evento GA4, é
  essa lista que decide o que vira registro no banco, sem tocar no GTM.
- `GTM_MAPA_EVENTOS` (opcional): traduções além da padrão
  (`purchase` vira `conversao`), no formato `nome_ga4:nome_painel` (ex:
  `generate_lead:quiz_finalizado` pra que o lead apareça no card de marcos
  do meio do funil). `conversao` é só pra venda.

As variáveis valem por ambiente na Vercel (Production, Preview). Pra
testar num deploy de Preview, elas precisam estar marcadas pra Preview
também.

### 2. Configuração da tag no GTM (container server)

Na tag "Solicitação HTTP" vinculada ao trigger "Todos os Eventos - GA4":

- **Método:** POST
- **URL:** `https://SEU-DOMINIO/api/track`
- **Header:** `x-gtm-secret: <mesmo valor de GTM_SERVER_SECRET>`
- **Corpo (JSON)**, montado com as variáveis já disponíveis nesse
  trigger:
  ```json
  {
    "site": "relinq-sales",
    "evento": "{{Nome do Evento}}",
    "pagina": "{{Page Location}}",
    "visitor_id": "{{Client ID}}",
    "user_agent": "{{User Agent}}"
  }
  ```
  `site` fica fixo em `"relinq-sales"`, já que essa tag é dedicada a essa
  LP. As UTMs saem da `pagina` (URL completa); se mandar `utm_*` no corpo,
  o valor da tag tem prioridade. `user_agent` (variável de **Dados do
  evento** `user_agent`) só serve pro dispositivo do lead/compra; sem ela,
  o evento é gravado normalmente.

### 3. Testando

1. Confirme que o `<script>` do tracker na Sales tem
   `data-datalayer="off"`.
2. Publique a tag em modo **Preview** do GTM e confirme no debug que ela
   dispara com status `201` (evento aceito) ou `204` (evento fora da
   allowlist ou que o tracker já mede, o que é normal). `401` significa
   que o segredo da tag não bate com o `GTM_SERVER_SECRET` da Vercel,
   `404` significa site não cadastrado em `/sites`, e `500` é erro no
   servidor.
3. Faça um lead de teste e abra a pessoa na **Jornada**: o lead tem que
   aparecer na mesma linha do tempo da visita. Se aparecer um evento
   `generate_lead` solto, com um visitante só de números, o par ainda não
   foi formado (falta a migration-12, ou não houve outro evento do
   tracker antes do lead).
4. Confirme, no mesmo Preview, que a tag da Meta continua disparando
   normalmente. Só então publique a versão do container.

---

## Apps nativos (iOS/Android) — identificar de onde a pessoa acessou

Quando o onboarding/fluxo roda em telas 100% nativas (Swift/Kotlin, sem
WebView), não existe `tracker.js` rodando — então o próprio app precisa
chamar `POST /api/track` diretamente, do mesmo jeito que o GTM server-side
faz (ver seção "Sites que usam GTM" acima), só que sem o header `x-gtm-secret` (esse caminho é
só pra integrações servidor-a-servidor autenticadas; o app nativo usa o
mesmo caminho do navegador, sem header extra).

O que muda em relação ao `tracker.js` é só o campo `dispositivo`: em vez de
deixar o tracker detectar (`mobile`/`tablet`/`desktop`, só existe pra web),
o app manda um valor fixo:

- `"app_ios"` — app nativo iOS
- `"app_android"` — app nativo Android

```json
{
  "site": "relinq-onboarding",
  "evento": "visita",
  "visitor_id": "uuid-gerado-e-guardado-pelo-app",
  "dispositivo": "app_ios"
}
```

- `visitor_id` deve ser um identificador estável por instalação (ex: um
  UUID gerado uma vez e salvo localmente), do mesmo jeito que o
  `localStorage` faz na web — é o que liga "visitou", "iniciou o
  onboarding" e "concluiu" à mesma pessoa nos relatórios e no funil de
  `/onboarding`.
- Os outros eventos (`onboard_algumacoisa` pra cada tela, `quiz_finalizado`
  na conclusão) seguem exatamente a mesma convenção da seção "Onboarding/quiz
  de várias telas dentro do próprio app", só trocando quem dispara a
  chamada HTTP (o app nativo, no lugar do `relinqTrackPasso` do JS).

Com isso, o painel (pizza de dispositivo no "Painel por LP", seção
"Dispositivo" em Relatórios, Modo TV) passa a mostrar **App iOS**, **App
Android**, **Celular (web)** e **Computador** como categorias separadas.

---

## Microsoft Clarity (gravação de sessões e mapas de calor)

O `tracker.js` carrega o [Microsoft Clarity](https://clarity.microsoft.com)
sozinho (projeto `zqir98b6vc`), então **toda LP que tem o tracker já é
gravada**, sem colar outro script. Em cada sessão o tracker põe:

- as tags `relinq_site` (slug da LP) e `relinq_visitor` (o mesmo ID da
  Jornada) — no Clarity, filtre por **Tags personalizadas** pra achar as
  gravações de uma LP ou de uma pessoa;
- os eventos do tracker (cliques, WhatsApp aberto, conversão, quiz...) como
  eventos personalizados do Clarity, menos os contínuos (rolagem, tempo,
  progresso de vídeo), que o Clarity já mede;
- prioridade de gravação nas sessões com clique ou conversão (só faz
  diferença acima de 100 mil sessões/dia, quando o Clarity amostra).

Pra **desligar numa LP**: `data-clarity="off"` no `<script>` do tracker. Se
a página já tiver o próprio Clarity, o tracker não carrega outro; só
acrescenta as tags.

O Clarity mascara campos de formulário por padrão, mas grava a navegação:
vale citar o Clarity na política de privacidade das LPs.

### Aba `/clarity` no painel

Mostra os números agregados que o Clarity calcula: sessões, usuários,
rolagem, tempo ativo, sinais de frustração (rage click, clique morto, volta
rápida, erro de JavaScript...), páginas, canais, dispositivos, navegadores e
países. Pra funcionar:

1. Rode `db/migration-11.sql` no banco.
2. No Clarity: **Settings → Data Export → Generate new API token**.
3. Na Vercel, crie `CLARITY_API_TOKEN` (o token) e `CRON_SECRET` (valor
   aleatório, `openssl rand -hex 32`) e faça um novo deploy.

A API do Clarity só devolve as últimas 24–72h e aceita **10 chamadas por dia**.
Por isso o painel nunca consulta o Clarity direto: cada coleta faz 3 chamadas
(geral, por URL e por canal) e guarda as respostas em `clarity_coletas`.
Uma coleta automática roda todo dia à meia-noite de Brasília (cron em
`vercel.json`, só em produção) e vira uma linha do histórico diário; o botão
**Coletar agora** permite mais duas no mesmo dia. A resposta bruta da
última coleta fica visível no fim da página.

Os mesmos números aparecem em mais dois lugares:

- **Painel por LP**, na seção "Comportamento na página (Clarity)": rolagem,
  tempo ativo e sinais de frustração da LP escolhida. As páginas de cada LP
  são reconhecidas pelo campo **Domínio** do cadastro (aceita mais de um,
  separados por vírgula), e os números são
  sempre da última coleta (24h), não do período filtrado no painel.
- **Jornada**: além da lista de clientes (quem tem cadastro), a opção
  **Todos os visitantes** lista todo mundo do período (24h, 7, 30 ou 90
  dias) pelo ID anônimo, com LP, origem, visitas, cliques e resultado, com
  filtro por LP e por pedaço do ID. O botão "Ver gravações no Clarity" (na
  linha de cada visitante e no topo da jornada) abre no Clarity a lista de
  gravações já filtrada pela tag `relinq_visitor` daquela pessoa (no Painel
  por LP, pela tag `relinq_site` da LP), nos últimos 30 dias. Quando a última
  visita é anterior à instalação do Clarity (ou de mais de 30 dias), o botão dá lugar a um aviso.

## Anúncios da Meta (aba `/anuncios`)

Traz do Gerenciador de Anúncios o investimento, as impressões, os cliques e os
resultados de cada campanha, conjunto e anúncio, dia a dia, e o estado de cada
um (no ar, pausado, em análise, reprovado) com o orçamento. Ao lado, mostra o
que o **tracker** viu dos visitantes desses anúncios: quantos chegaram de fato
no site, quantos converteram e quanto custou cada conversão. A leitura usa um
token **só de leitura**; pausar, reativar e mudar orçamento (ver "Mudando
campanhas pelo painel", abaixo) é opcional e usa outro token.

Pra funcionar:

1. Rode `db/migration-15.sql` no banco.
2. No **Business Manager → Configurações do negócio → Usuários do sistema**,
   crie um usuário do sistema, dê a ele acesso à conta de anúncios e gere um
   token só com `ads_read` (validade "Nunca").
3. Na Vercel, crie `META_ACCESS_TOKEN` (o token) e `META_AD_ACCOUNT_IDS` (o
   número depois de `act=` na URL do Gerenciador; várias contas separadas por
   vírgula). O `CRON_SECRET` é o mesmo do Clarity. Faça um novo deploy.

Como o Clarity, o painel nunca consulta a Meta na hora de mostrar: cada coleta
grava em `meta_anuncios_diario` (números por anúncio e dia) e `meta_anuncios`
(estado atual). A primeira coleta traz 30 dias; as seguintes regravam os
últimos 7, porque a Meta ainda ajusta gasto e conversões atribuídas por alguns
dias. Coletas acontecem pelo cron diário (06:00 de Brasília, `vercel.json`),
pelo botão **Atualizar agora** e sozinhas quando alguém abre a aba e os números
têm mais de 1h (no máximo uma a cada 3 minutos).

Enquanto a aba está aberta (e visível) num período que inclui hoje, ela também
faz uma **atualização rápida a cada 2 minutos**: busca só ontem e hoje na Meta
(3 a 4 chamadas) e relê os visitantes do tracker. Várias abas abertas não
multiplicam as chamadas (intervalo mínimo e trava no banco valem pro painel
todo). Mesmo assim, a Meta conta os **cliques com algumas horas de atraso**
(o gasto chega quase na hora): no dia corrente é normal ter mais visitantes
que cliques, e a aba avisa em vez de mostrar "Chegaram" acima de 100%.

### Marcando os anúncios (UTMs)

Pro tracker saber de qual anúncio cada visitante veio, cole em **Rastreamento →
Parâmetros de URL** de cada anúncio:

```
utm_source={{site_source_name}}&utm_medium=paid&utm_campaign={{campaign.name}}&utm_term={{adset.name}}&utm_content={{ad.id}}
```

A Meta troca cada `{{...}}` na hora do clique. O anúncio vai por ID (casa exato
mesmo se renomearem); campanha e conjunto por nome, pra continuarem legíveis
no Painel por LP e na VSL. Anúncios marcados com o **nome** em `utm_content`
também são reconhecidos (com desempate por campanha e conjunto quando há nomes
repetidos), mas só em visitas que parecem vir da Meta (`utm_source` do
Facebook/Instagram ou `fbclid`). A aba avisa quando um anúncio no ar está sem
a UTM e lista as visitas da Meta que não bateram com nenhum anúncio.

Os números da Meta ("Meta conta": leads, compras, conversas) e os do tracker
nunca vão bater exatamente: a Meta usa a janela de atribuição da conta (conta
quem viu o anúncio e converteu dias depois), e o tracker só conta quem chegou
pelo link e converteu dentro do período.

### Campanhas vinculadas a LPs e VSLs

Rode `db/migration-17.sql` no banco. Depois disso:

- **Painel por LP**: a faixa "Anúncios da Meta" (abaixo dos cartões) tem
  **Vincular campanhas**. Com campanhas vinculadas, mostra o investimento, os
  cliques no link, o CPC e o custo por resultado da meta da LP no período.
- **VSL**: no lugar do investimento digitado aparece **Puxar da Meta:
  vincular campanhas**. Com o vínculo, o investimento vem sozinho e daí saem
  custo por conversão, ROAS e resultado. Uma VSL sem campanhas próprias usa
  as da LP dela.

Os números vêm das tabelas da aba Anúncios (por isso só dá pra vincular
campanhas que a aba já coletou) e o funil continua contando todos os
visitantes da LP/VSL. Qualquer pessoa logada pode vincular; cada troca vai
pra auditoria.

### Mudando campanhas pelo painel (opcional)

Com `META_WRITE_TOKEN` configurado, **admins** veem um botão **Alterar** em
cada linha da tabela (campanha, conjunto ou anúncio), que permite:

- **pausar** ou **reativar** (nunca exclui nem arquiva);
- mudar o **orçamento diário** de campanhas e conjuntos que têm orçamento
  diário próprio (orçamento total/vitalício continua só pelo Gerenciador).

Proteções (todas no servidor, em `lib/metaEscrita.js`):

- token separado do de leitura, com `ads_management`: sem ele, a aba
  continua só de leitura, e revogá-lo no Business Manager desliga as mudanças
  na hora;
- só usuários **admin**; membros veem só o histórico;
- só objetos das contas em `META_AD_ACCOUNT_IDS`;
- a janela lê o estado **na Meta, na hora**, mostra o antes → depois e pede
  confirmação; se alguém mexeu pelo Gerenciador entre abrir e confirmar, a
  mudança é recusada e a janela mostra o estado novo;
- orçamento: no máximo **+50% por mudança** (pra baixar não há limite) e,
  se `META_ORCAMENTO_DIARIO_MAX` existir, nunca acima dele;
- no máximo **20 mudanças por pessoa por hora**;
- cada pedido é gravado na **auditoria antes** de chamar a Meta (se não der
  pra gravar, nada muda) e completado com o resultado; depois a Meta é lida de
  novo pra confirmar. O histórico aparece no fim da aba Anúncios ("Mudanças
  feitas pelo painel", com quem fez e o motivo, se informado) e em Usuários →
  Atividade recente.

Pra ligar:

1. No **Business Manager → Configurações do negócio → Usuários do sistema**,
   crie um **segundo** usuário do sistema (ex.: `tracker-escrita`, função
   Funcionário), dê a ele a função "Desenvolver app" no mesmo app e, na conta
   de anúncios, a tarefa **Gerenciar campanhas**.
2. Gere um token desse usuário só com **`ads_management`** (validade
   "Nunca").
3. Na Vercel, crie `META_WRITE_TOKEN` (marque como **Sensitive**) e,
   opcionalmente, `META_ORCAMENTO_DIARIO_MAX` (teto do orçamento diário, na
   moeda da conta, ex.: `500`). Faça um novo deploy.

Também dá pra usar **um usuário do sistema só**: dê a ele "Gerenciar
campanhas" e gere um token com `ads_management`. Atenção: na Meta a permissão
fica no par usuário + app, não em cada token, então qualquer token desse
usuário (inclusive um antigo, gerado só com `ads_read`) passa a poder mudar
campanhas. É o que este painel usa hoje: as proteções que valem são as do
painel (só admin, limites, auditoria). Pra desligar as mudanças sem perder a
leitura, basta apagar `META_WRITE_TOKEN` na Vercel e fazer um novo deploy.

Não precisa de migration nova: o histórico usa a tabela `auditoria`
(migration-16).

## Resumo do dia com IA (aba "Resumo do dia")

Todo dia por volta das **07:30 de Brasília** o Claude escreve o resumo do
**dia anterior** de cada LP pro time de marketing. Quem escreve é uma
**tarefa agendada do Claude Code na nuvem**, na conta Claude do time: não
usa chave da API da Anthropic nem gera cobrança à parte (usa o limite de uso
da assinatura). O resumo tem aba própria, **"Resumo do dia"** (`/resumo`), a
primeira do menu e a que abre depois do login (quem chegou ao login por um
link de outra aba volta pra ela).

Com **"Todas as LPs"** a aba mostra um cartão por LP: selo do dia (Dia bom /
Dia normal / Pede atenção), a manchete e três números (visitantes, taxa e
total do resultado da LP, com a variação contra a média dos 7 dias antes).
As que pedem atenção vêm primeiro. Clicar no cartão abre a LP:

- **manchete** e **resumo** do dia, com o selo;
- **cartões** com visitantes, resultado da meta, quem clicou em algum botão,
  quem saiu sem interagir e o tempo na página, comparados com a média dos 7
  dias antes (com a linha dos últimos 8 dias);
- **O que chamou atenção** (até 5 fatos com número) ao lado do **caminho do
  visitante** (entraram → clicaram → resultado);
- **O que melhorar**: mudanças concretas na página, oferta, campanha,
  formulário ou vídeo, cada uma com o porquê (o número que a sustenta), o que
  fazer e o impacto esperado;
- **Os números em detalhe**: origem, celular x computador, até onde leram a
  página, horário das visitas, vídeo, botões mais clicados e sinais de
  frustração do Clarity;
- **Gravações que valem assistir**: até 3 visitantes escolhidos pelo Claude
  (entre quem converteu, quem clicou e não converteu e quem leu tudo sem
  clicar), com o que observar e o botão que abre a gravação dele no Clarity;
- **Avisos sobre os dados**: problema de tracking ou dado faltando, separado
  das melhorias.

Os gráficos usam os mesmos números que o Claude leu (guardados junto do
resumo), então texto e tela não divergem. O seletor volta a dias anteriores
(até 30), e a URL guarda LP e dia (`/resumo?site=<slug>&dia=AAAA-MM-DD`), pra
mandar o link de um resumo pra alguém. O resumo **não segue o período**
filtrado nas outras abas: é sempre de um dia inteiro.

**Como funciona.** A tarefa agendada chama
`GET https://relinq-tracker.vercel.app/api/resumo-diario-externo`, que devolve
as instruções de análise, o formato da resposta (JSON Schema) e os números de
cada LP com pelo menos **5 visitantes** no dia anterior que ainda não tem
resumo. Pra cada LP, ela escreve o resumo e manda de volta em `POST` na mesma
rota, que confere o formato e grava em `resumos_diarios`. As instruções
ficam no código (`lib/resumoDiario.js`, `INSTRUCOES`), então pra mudar o
jeito de analisar basta mudar ali e fazer deploy: a tarefa agendada não muda.

O Clarity não deixa exportar o conteúdo das gravações, então o Claude não
"assiste" nada. Ele lê:

- do tracker: funil até o resultado (pela **meta** do cadastro da LP),
  rejeição, rolagem, tempo, cliques por botão, vídeo, horários, e a quebra
  por origem, campanha, criativo e dispositivo, comparando com a média dos 7
  dias anteriores e o mesmo dia da semana passada;
- do Clarity: rolagem, tempo ativo e sinais de frustração das páginas da LP,
  da coleta da meia-noite (precisa do Domínio no cadastro da LP);
- o perfil de até 12 visitantes candidatos a gravação (dispositivo, origem,
  campanha, rolagem, tempo, cliques), identificados só por código (V1, V2...).

Nenhum dado pessoal sai do painel: nada de nome, e-mail, celular, cidade ou
ID do visitante. O JSON exato que o Claude leu fica em
`resumos_diarios.dados_json`, pra conferir de onde saiu cada afirmação.

**Rota da tarefa** (`/api/resumo-diario-externo`, protegida pelo segredo
`RESUMO_IA_SECRET` em `Authorization: Bearer <segredo>`):

- `GET` → dia de ontem; `?dia=AAAA-MM-DD` escolhe outro dia; `&refazer=1`
  inclui as LPs que já têm resumo (pra refazer);
- `POST` com `{ "slug", "dia", "modelo", "resumo" }` grava o resumo de uma
  LP (refazer um dia sobrescreve).

O segredo só abre essa rota: números agregados das LPs e gravação dos
resumos, nada do resto do painel.

**Pra ligar:**

1. Rode `db/migration-14.sql` no banco.
2. Gere um segredo (`openssl rand -hex 32`) e crie na Vercel a variável
   `RESUMO_IA_SECRET` com ele. Faça um novo deploy.
3. No Claude Code (claude.ai/code), no ambiente que a tarefa usa:
   - em **Network access**, libere `relinq-tracker.vercel.app` (ou acesso
     total à internet);
   - em **Environment variables**, crie `RESUMO_IA_SECRET` com o mesmo valor.
4. Crie a tarefa agendada (claude.ai/code/routines) para
   `CRON_TZ=America/Sao_Paulo 30 7 * * *`, com o prompt de
   `docs/resumo-diario-tarefa.md`. Use "Run now" uma vez pra testar.

Se um dia falhar (tarefa não rodou, painel fora do ar), rode a tarefa de
novo pelo "Run now": ela só completa as LPs que ficaram sem resumo.

## Usando o painel

- **Seletor de LP** (topo): escolhe uma LP específica, ou **"📊 Todas as
  LPs juntas"** pra ver tudo somado de uma vez.
- **Atualização automática**: os números se atualizam sozinhos a cada 10
  segundos, sem precisar dar F5 — bom pra deixar o painel aberto numa TV.
  O clique/evento em si já é gravado instantaneamente; o intervalo de 10s
  é só sobre quando a *tela* vai buscar de novo os dados atualizados.
- **Filtro de datas**: período customizado ou atalhos (Hoje, 7 dias, 30
  dias).
- **Gráfico de colunas**: Visitas / Cliques / Conversões por dia.
- **Seções recolhíveis**: clique no título de qualquer seção pra
  esconder/mostrar (útil conforme a lista de tipos de clique cresce).
- **Busca em "Cliques por tipo"**: filtra tanto essa tabela quanto o
  "Detalhamento por botão" pelo nome do evento ou do rótulo.
- **`/visao-geral`**: compara todas as LPs cadastradas lado a lado, uma
  linha por LP.
- **`/relatorios`**: relatório de engajamento (dispositivo, profundidade de
  rolagem e tempo médio na página). Filtra por uma ou várias LPs e por
  período, compara com o período anterior (variação % nos cards e linha
  tracejada nos gráficos), compara LPs lado a lado e exporta a tabela
  resumo em CSV. O tempo médio limita cada medição a 30 min
  (`TEMPO_MAXIMO_SEGUNDOS` em `pages/api/relatorios.js`) pra uma aba
  esquecida aberta não distorcer a média.
- **WhatsApp: abriu de verdade?** Todo clique em link de WhatsApp (`wa.me`,
  `api.whatsapp.com`, `whatsapp:`) continua gerando `clique_whatsapp`; em seguida
  o `tracker.js` confere se a página saiu de cena (o app ou a aba do WhatsApp Web
  assumiu a tela): em até 3 s gera `whatsapp_aberto` (com `valor` = ms até sair);
  se nada acontecer, `whatsapp_nao_abriu`; se sair depois (até 15 s, ex: o iPhone
  pergunta "Abrir no WhatsApp?"), gera também `whatsapp_aberto`. O painel conta
  por **visitante** (quem tem "aberto" nunca vira "não abriu") e clique duplo em
  menos de 3 s conta uma vez. Vale nas LPs que já estão no ar, sem reinstalar: o
  script é servido pelo próprio tracker. Só mede a abertura de quem clica depois
  da atualização (por isso o painel mostra "medida em X de Y"). Importante: isso
  prova que o WhatsApp abriu, **não** que a mensagem foi enviada.
- **Perfil da LP (meta principal e eventos esperados)**: em "Cadastrar LP" cada
  LP escolhe a meta (card criado, conversão, conclusão de cadastro — o
  `quiz_finalizado`, fim do onboarding — ou contato no WhatsApp) e, se
  quiser, os eventos esperados. Com meta, o painel mostra cards "Meta" no topo,
  o funil e o resumo seguem a meta, e a TV usa os números dela. Em "Todas as
  LPs", vale a meta em comum (se as LPs tiverem metas diferentes, fica o modo
  automático). A tela **Saúde do tracking** avisa quando um evento esperado
  some (evento frequente sem chegar há mais de 24 h) ou nunca chega (com pelo
  menos 20 visitas em 7 dias). Precisa de `db/migration-6.sql`; sem ela tudo
  segue no modo automático.
- **Geografia ("De onde vêm os visitantes")**: ranking de estados e cidades dos
  visitantes, com quantos cards cada um gerou, uma frase no resumo e os estados
  na TV. O `/api/track` lê os cabeçalhos que a **Vercel** envia
  (`x-vercel-ip-country`, `x-vercel-ip-country-region`, `x-vercel-ip-city`) e grava
  só país, estado e cidade; **o IP nunca é guardado**. Para ativar, rode uma vez
  `db/migration-5.sql` no banco. Antes disso o tracker segue gravando normalmente,
  sem localização (ele confere as colunas sozinho, no máximo 1 min depois da
  migration). Só eventos novos têm localização; os antigos ficam em branco. Chamadas
  do GTM server-side não recebem localização (o IP delas é o do servidor do GTM).
  Fora da Vercel (ex: `npm run dev`) os cabeçalhos não existem. A cidade é
  aproximada (em celular a operadora pode indicar outra cidade); o estado é mais
  confiável. A tela **Saúde do tracking** mostra "Visitas com localização" por LP
  pra conferir que está funcionando.
- **Avisos de "Novo card criado"**: em qualquer página do painel aparece um
  popup (LP, origem e campanha, sem dado pessoal) quando um card é criado. O
  painel consulta `/api/cards-novos` a cada 15s; ao abrir, só marca o ponto de
  partida, então nunca avisa cards antigos. O sino no menu lateral liga/desliga
  o aviso, o som e a **notificação do sistema** (aparece com a aba em segundo
  plano; o navegador pede permissão uma vez). Limites: só funciona com o painel
  aberto em alguma aba (com o navegador fechado seria preciso Web Push), abas
  ocultas podem atrasar até ~1 min, e o som só toca depois de você interagir
  com a página. No modo TV o aviso é grande e há uma faixa com os últimos cards
  do dia; o botão de alto-falante liga o som.
- **`/saude` (saúde do tracking)**: um cartão por LP com semáforo (verde: evento
  na última hora; âmbar: entre 1 h e 24 h; vermelho: mais de 24 h sem eventos),
  último evento e última visita, eventos por hora nas últimas 24 h, o que
  chegou nos últimos 7 dias (visitas, rolagem e tempo na página são enviados
  sozinhos pelo `tracker.js`; se algum não chega, o script da LP pode estar
  desatualizado), % de visitantes identificados, % de visitas com UTM e o botão
  "Copiar script de instalação" já com o `data-site` da LP. Atualiza a cada 30s.
  As idades são calculadas no banco (`NOW()`), sem depender de fuso.
- **Cor de cada LP**: escolhida em "Cadastrar LP" (paleta ou cor livre) e usada
  em chips, tabelas, no seletor do painel e no modo TV. Para salvar a cor,
  rode uma vez `db/migration-4.sql` no banco. Sem isso nada quebra: cada LP
  usa uma cor automática e o cadastro avisa que a cor não foi salva.
- **Resumo em uma frase** (painel, relatórios e modo TV): no topo, um texto com
  visitantes, variação contra o período anterior, melhor origem, horário de
  pico e resultado (cards, conversões ou cliques). No filtro "Hoje" ele compara
  com ontem só até a mesma hora (`?ateAgora=1` em `/api/stats`), pra não
  parecer queda só porque o dia ainda não acabou.
- **`/tv` (modo TV)**: painel de números grandes. Ao abrir, mostra "Todas as LPs"
  e fica **pausado**; aperte o play para alternar sozinho entre as LPs. O botão
  "LPs" escolhe quais entram (a soma de todas e/ou cada LP; pelo menos uma fica
  marcada). Período (hoje, 7 ou 30 dias), tempo em cada LP (10, 20 ou 30s) e as
  LPs escolhidas ficam salvos no navegador; o play não (sempre abre pausado).
  Os controles aparecem ao mexer o mouse; teclas: ← e → trocam de LP (mesmo
  pausado), espaço pausa/retoma, F tela cheia, Esc fecha o menu de LPs.
- **Menu lateral e tema**: o menu fica fixo à esquerda (gaveta no celular) e
  a barra de filtros acompanha a rolagem. O botão "Tema claro/escuro" no
  menu guarda a escolha no navegador (padrão: escuro).
- **Painel principal**: cada card mostra a tendência dos dias do período e a
  variação contra o período anterior (mesma duração, logo antes). Também tem
  o funil de visitantes (visita, clique, card, conversão) e o mapa de calor
  de visitas por dia da semana e hora. As horas aparecem no horário de
  Brasília: o painel descobre sozinho o fuso do relógio do banco (`lib/fuso.js`)
  e converte, sem configuração. Para outro fuso, defina `FUSO_EXIBICAO_HORAS`
  (ex: `-4`). A tela Jornada usa a mesma conversão. Os dias (filtros e gráficos
  por dia) ainda viram à meia-noite do relógio do banco.
- **Cards criados (formulário da LP de evento)**: o próprio `tracker.js`
  observa a caixa de sucesso do formulário (`#reg-success`) e dispara
  `card_criado` quando ela aparece, ou seja, depois que o card foi criado
  (sem alterar o código da LP; basta ter o `<script>` do tracker instalado).
  Para outras LPs, use `data-sucesso="#seletor"` (e, opcionalmente,
  `data-sucesso-evento="nome"`) no `<script>` de instalação.
  Quando existe ao menos um evento `card_criado` no período, o painel e o
  `/relatorios` mostram "Cards criados" e "Taxa de cards" (visitantes
  únicos que criaram card ÷ visitantes únicos); no relatório entram também
  na comparação entre LPs, no gráfico diário e no CSV.
- **`/clientes` (dados de quem preencheu o cadastro)**: diferente do resto
  do tracker, essa tela guarda dado pessoal de verdade (nome, e-mail,
  celular, empresa, plano, cupom) — pensada pra quando o formulário de
  cadastro/checkout é em outro sistema (ex: `app.relinqbeauty.com.br`), não
  na própria LP, então o tracker não vê o envio sozinho. Esse outro sistema
  precisa mandar os dados pro tracker manualmente, com um POST autenticado:
  ```
  POST /api/lead-checkout
  Header: x-lead-secret: <mesmo valor de LEAD_CHECKOUT_SECRET>
  Body (JSON): { "visitor_id": "...", "nome": "...", "email": "...",
                 "celular": "...", "empresa": "...", "cupom": "...",
                 "plano": "...", "ciclo": "..." }
  ```
  O `visitor_id` é o mesmo que já chega em `?relinq_visitor=...` na URL do
  sistema externo (o `tracker.js` já propaga esse parâmetro sozinho em
  qualquer link pra outro domínio) — é por ele que o tracker descobre de
  qual LP esse cliente veio (olhando o último evento conhecido desse
  visitante), sem precisar de nenhum parâmetro novo na URL. Recomendado
  disparar esse POST assim que os dados básicos forem preenchidos (ex: ao
  clicar em "Continuar" no primeiro passo do formulário), não só no envio
  final — assim quem abandona no meio do caminho também aparece na lista.
  Pra um cadastro em várias etapas, dá pra chamar esse endpoint uma vez por
  etapa (cada uma mandando só os campos que já tem) sem medo de duplicar:
  com `db/migration-9.sql` rodada, o `visitor_id` é único em `clientes` e
  cada chamada seguinte **atualiza** a linha existente (só sobrescreve os
  campos que vierem preenchidos; um campo omitido numa chamada não apaga o
  que já tinha sido salvo antes).

  A coluna "Converteu" na tela é calculada na hora, cruzando o `visitor_id`
  com o evento `conversao` já existente — não precisa de nenhuma ação
  extra pra ela funcionar. Precisa de `db/migration-7.sql`; sem ela a tela
  mostra um aviso pra rodar a migration, sem quebrar o resto do painel.
- **`/onboarding` (funil de um fluxo de várias telas dentro do app)**: pensada
  pra wizards de configuração como o onboarding do `app.relinqbeauty.com.br`
  (várias etapas na mesma página, sem reload) — ver a seção "Onboarding/quiz
  de várias telas dentro do próprio app" acima pra como instrumentar. Mostra
  quantos visitantes iniciaram, quantos concluíram (evento `quiz_finalizado`)
  e a taxa de conclusão; o funil de etapas (`onboard_*`) com % de queda e
  tempo médio em cada uma, na ordem de quantos visitantes chegaram nelas; a
  quebra das respostas curtas (rotuladas) e estruturadas (via `respostas`)
  por etapa; e a lista de quem abandonou no meio do caminho, com link direto
  pra `/jornada` daquele visitante. O funil (etapas/tempo/conclusão) funciona
  só com `events`, sem nenhuma migration nova; o conteúdo detalhado das
  respostas estruturadas precisa de `db/migration-8.sql` — sem ela, o resto
  da tela funciona normalmente.

---

## Estrutura do projeto

```
relinq-tracker/
  db/schema.sql          -> schema inicial do MySQL (tabelas sites e events)
  db/migration-2.sql     -> adiciona colunas de engajamento (visitor_id, dispositivo, etc.)
  db/migration-3.sql     -> adiciona a coluna "rotulo" (qual botão específico)
  lib/db.js              -> conexão com o MySQL
  lib/auth.js             -> sessões no banco, cookie e comLogin() que protege as APIs (Node.js)
  lib/auth-edge.js         -> confere a assinatura do cookie no middleware (Edge Runtime, sem banco)
  middleware.js             -> exige login em tudo (menos as rotas públicas) e barra ações vindas de outros sites
  lib/senha.js               -> hash scrypt, regras de senha e senha temporária
  lib/limiteLogin.js          -> limite de tentativas de login por e-mail e por IP
  lib/usuarios.js              -> leitura de usuários, sessões e auditoria
  lib/useEu.js                  -> quem está logado (menu, avatar) e destino seguro depois do login
  lib/formatoConta.js            -> textos das telas de conta/usuários (datas, navegador, auditoria)
  next.config.js                  -> cabeçalhos de segurança
  db/migration-16.sql              -> tabelas "usuarios", "sessoes", "login_tentativas", "auditoria"
  components/Relogio.js      -> relógio ao vivo no cabeçalho do painel
  components/Resumo.js         -> resumo em linguagem natural (painel e relatórios)
  components/geo.js              -> nomes dos estados e cidades (sigla -> nome)
  components/PerfilLPCampos.js    -> meta e eventos esperados no cadastro de LPs
  lib/perfil.js                    -> catálogo de metas/eventos esperados e números da meta
  db/migration-6.sql                -> colunas meta_principal e eventos_esperados em sites
  db/migration-5.sql              -> colunas pais/estado/cidade em events (geografia)
  components/useAvisoCards.js   -> consulta cards novos, popup, som e notificação do sistema
  components/AvisosCards.js      -> popup "Novo card criado"
  components/MenuAvisos.js        -> sino do menu lateral (preferências dos avisos)
  pages/api/cards-novos.js         -> cards criados desde um id (protegida)
  components/coresLP.js         -> cores das LPs e bolinha colorida
  components/SeletorCor.js       -> escolha de cor no cadastro de LPs
  pages/saude.js                  -> saúde do tracking por LP
  pages/api/saude.js               -> dados da saúde do tracking (protegida)
  db/migration-4.sql                -> coluna "cor" da tabela sites
  components/Shell.js          -> menu lateral, cabeçalho da página e tema claro/escuro
  components/CartaoKpi.js       -> card de número com mini gráfico (sparkline)
  components/Delta.js            -> variação ▲▼ (% e pontos percentuais)
  components/Secao.js             -> seção recolhível
  components/Icones.js             -> ícones (SVG) usados no lugar de emojis
  components/Esqueleto.js           -> placeholder de carregamento
  components/EstadoVazio.js          -> tela vazia com orientação
  pages/_document.js                  -> fonte (Manrope) e tema aplicado sem piscar
  pages/tv.js                          -> modo TV com rotação entre LPs
  styles/shell.module.css               -> estilos do menu lateral
  styles/tv.module.css                   -> estilos do modo TV
  pages/api/track.js          -> recebe eventos do tracker.js e (autenticado) do GTM server-side (pública, sem login)
  pages/api/sites.js            -> cadastra/lista as LPs (protegida)
  pages/api/stats.js              -> calcula as métricas do painel (protegida)
  pages/api/login.js                -> confere e-mail/senha (com limite de tentativas), cria a sessão
  pages/api/logout.js                 -> encerra a sessão no banco e apaga o cookie
  pages/api/primeiro-acesso.js         -> cria o primeiro admin (só com a tabela de usuários vazia)
  pages/api/eu.js                       -> a própria conta: dados, sessões, trocar senha
  pages/api/usuarios.js                  -> gestão de usuários e auditoria (só admin)
  pages/login.js                        -> tela de login e de primeiro acesso
  pages/conta.js                         -> Minha conta (trocar senha, onde está logado)
  pages/usuarios.js                       -> aba Usuários (só admin)
  styles/usuarios.module.css               -> estilos de Minha conta e Usuários
  pages/index.js                          -> painel principal (visitas, cliques, conversões, UTMs, vídeo)
  pages/sites.js                            -> tela de cadastro de LPs
  pages/visao-geral.js                        -> comparativo entre todas as LPs
  pages/relatorios.js                           -> relatório de dispositivo, rolagem e tempo (com comparação e CSV)
  pages/api/relatorios.js                         -> métricas do relatório (protegida)
  styles/relatorios.module.css                      -> estilos exclusivos da página de relatórios
  lib/filtroUrl.js                                    -> filtro (LP/período) persistente na URL e no navegador
  components/Ajuda.js                                  -> ícone "?" com popover explicando uma métrica/seção
  lib/ajuda.js                                          -> textos usados pelo componente Ajuda
  styles/ajuda.module.css                                -> estilos do componente Ajuda
  pages/clientes.js                                        -> tela "Clientes": dados de quem preencheu o cadastro
  pages/api/clientes.js                                     -> lista os clientes com filtro (protegida)
  pages/api/lead-checkout.js                                 -> recebe os dados do formulário de cadastro/checkout de fora (pública, autenticada por segredo)
  db/migration-7.sql                                          -> tabela "clientes"
  db/migration-9.sql                                           -> visitor_id único em "clientes" (POST em várias etapas sem duplicar)
  pages/onboarding.js                                            -> tela "Onboarding": funil, tempo e respostas de fluxos internos (ex: app.relinqbeauty.com.br)
  pages/api/onboarding.js                                         -> estatísticas do onboarding (funil, conclusão, respostas, abandonos) (protegida)
  db/migration-8.sql                                               -> tabela "onboarding_respostas"
  public/tracker.js                             -> snippet único a ser instalado em qualquer LP (também carrega o Clarity)
  pages/clarity.js                                -> tela "Clarity": números agregados do Microsoft Clarity
  pages/api/clarity.js                             -> lê as coletas guardadas e faz coleta manual (protegida)
  pages/api/clarity-coletar.js                      -> coleta diária do cron da Vercel (pública, autenticada por CRON_SECRET)
  lib/clarity.js                                     -> chamada à API de exportação do Clarity e leitura da resposta
  db/migration-11.sql                                 -> tabela "clarity_coletas"
  pages/anuncios.js                                    -> tela "Anúncios": campanhas da Meta cruzadas com o tracker
  pages/api/anuncios.js                                -> lê os anúncios + visitantes e faz coleta manual (protegida)
  pages/api/anuncios-coletar.js                        -> coleta diária do cron da Vercel (pública, autenticada por CRON_SECRET)
  lib/meta.js                                          -> chamadas à Marketing API da Meta (leitura) e gravação
  lib/metaEscrita.js                                   -> mudanças nas campanhas (pausar, reativar, orçamento) com limites e auditoria
  pages/api/anuncios-mudar.js                          -> lê o estado na hora e faz a mudança (só admin)
  components/MudancaAnuncio.js                         -> janela de confirmação das mudanças
  lib/vinculos.js                                      -> campanhas da Meta vinculadas a LP/VSL e os números delas no período
  pages/api/campanhas-vinculadas.js                    -> lê e troca o vínculo (protegida)
  components/CampanhasVinculadas.js                    -> janela de escolher campanhas e faixa "Anúncios da Meta" do Painel por LP
  db/migration-17.sql                                  -> tabela "campanhas_vinculadas"
  lib/anuncios.js                                      -> cruzamento anúncio x visitante pelas UTMs
  db/migration-15.sql                                  -> tabelas "meta_contas", "meta_anuncios", "meta_anuncios_diario", "meta_coletas"
  vercel.json                                          -> agenda as coletas diárias do Clarity e da Meta
  lib/resumoDiario.js                                   -> resumo diário: junta os números do dia, instruções pro Claude, grava e lê
  pages/api/resumo-diario.js                             -> lê os resumos pro painel (protegida)
  pages/api/resumo-diario-externo.js                     -> rota da tarefa agendada do Claude Code (pública, autenticada por RESUMO_IA_SECRET)
  pages/resumo.js                                        -> aba "Resumo do dia" (cartões por LP e resumo completo com gráficos)
  docs/resumo-diario-tarefa.md                           -> prompt da tarefa agendada que escreve os resumos
  db/migration-14.sql                                    -> tabela "resumos_diarios"
```

---

## Login e usuários

Cada pessoa entra com **e-mail e senha próprios** (desde a migration-16).
Antes era um login só, dividido pelo time; agora dá pra saber quem fez o quê,
tirar o acesso de uma pessoa sem trocar a senha de todo mundo e deixar só
quem pode mexer nas campanhas da aba Anúncios.

**Papéis**
- **Admin**: usa o painel e gerencia usuários (aba **Usuários**, no grupo
  Operação, só aparece pra admin). Na aba Anúncios, é quem pode pausar,
  reativar e mudar orçamento (se `META_WRITE_TOKEN` estiver configurado).
- **Membro**: usa o painel inteiro (inclusive cadastrar LP, configurar VSL
  etc.), mas não vê nem mexe em usuários.

**Implantação (uma vez)**
1. Rode `db/migration-16.sql` no banco **antes** do deploy: sem as tabelas
   ninguém entra (a tela de login avisa).
2. Faça o deploy. Todo mundo que estava logado cai pro login (o cookie mudou).
3. Abra `/login`: com a tabela de usuários vazia, a tela abre em **Primeiro
   acesso**. Confirme o usuário e a senha antigos do time (`PAINEL_USER` /
   `PAINEL_PASSWORD`, que provam que é alguém do time) e crie a sua conta de
   admin.
4. Em **Usuários**, cadastre cada pessoa. O sistema gera uma **senha
   temporária**, mostrada uma vez só: passe pra pessoa por mensagem direta.
   No primeiro login ela é obrigada a criar a senha dela (até lá, só a tela
   Minha conta abre).
5. Quando o time estiver cadastrado, apague `PAINEL_USER` e
   `PAINEL_PASSWORD` da Vercel. Depois que existe um usuário eles já não
   servem pra entrar; apagar só tira de circulação.
6. Modo TV: crie um usuário membro só pra TV (ex.: `tv@relinq.com.br`) e
   entre com ele na TV. A sessão dura 7 dias.

**Esqueceu a senha?** Um admin clica em **Resetar senha** na aba Usuários:
sai uma senha temporária nova, a antiga para de funcionar e a pessoa sai de
todos os aparelhos. Não há "esqueci minha senha" por e-mail (não há serviço
de envio configurado).

**O que protege o login**
- Senhas guardadas só como hash **scrypt** com sal próprio (`lib/senha.js`);
  mínimo de 10 caracteres, não pode ser o e-mail nem uma senha óbvia.
- **Limite de tentativas**: 5 senhas erradas pro mesmo e-mail em 15 min
  bloqueiam aquele e-mail por até 15 min; 30 erradas do mesmo IP bloqueiam o
  IP. E-mail inexistente e senha errada têm a mesma resposta e o mesmo tempo.
- **Sessões no banco** (tabela `sessoes`): o cookie leva um token aleatório e
  o banco guarda só o hash dele. Sair encerra a sessão de verdade; trocar a
  senha derruba os outros aparelhos; desativar alguém derruba na hora. Em
  Minha conta cada um vê onde está logado e pode sair dos outros aparelhos.
- **Protegido por padrão**: o `middleware.js` exige login em tudo, menos uma
  lista curta de rotas públicas (login, `/api/track`, `/api/lead-checkout`,
  crons e a rota do resumo externo, cada uma com o seu segredo). Página ou API
  nova já nasce protegida. As APIs do painel são exportadas com
  `comLogin(handler)` (`lib/auth.js`), que confere a sessão no banco — **toda
  API nova do painel precisa disso** (`comLogin(handler, { papel: "admin" })`
  pra restringir a admin).
- **Ações só de dentro do painel**: POST/PUT/PATCH/DELETE vindos de outro site
  são recusados (checagem de origem no middleware), além do cookie
  `SameSite=Lax`, `HttpOnly` e `Secure`.
- **Cabeçalhos de segurança** (`next.config.js`): o painel não abre dentro de
  iframe de outro site, HTTPS obrigatório depois da primeira visita, sem
  "adivinhação" de tipo de arquivo.
- **Auditoria** (tabela `auditoria`, visível em Usuários → Atividade
  recente): logins, senhas trocadas/resetadas, usuários criados, desativados e
  com papel mudado. As mudanças em campanha da parte 2 vão entrar aqui.

Sem verificação em duas etapas por enquanto (decisão de dez/2026): dá pra
acrescentar depois sem mudar o resto.

## Segurança e uso de dados

Conforme a política de uso da conta Claude da Relinq, nenhum dado real de
cliente, credencial ou informação sensível deve ser usado nos
testes/exemplos deste projeto — usar sempre dados fictícios.
