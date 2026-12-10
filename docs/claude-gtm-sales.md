# Instruções: tag do Relinq Tracker no GTM server-side da Relinq Sales

> **Preencha antes de enviar** (troque os colchetes):
> - Domínio do tracker na Vercel: `https://relinq-tracker.vercel.app/` (ex: `tracker.relinq.com.br`)
> - Domínio da Relinq Sales: `https://relinqsales.com.br/` (ex: `relinqsales.com.br`)

## Contexto

A Relinq usa um painel próprio de rastreamento, o **Relinq Tracker**. Ele
recebe eventos em `https://relinq-tracker.vercel.app/api/track`.

Na Relinq Sales, o GTM já funciona e manda dados para a **Meta**. Isso **não
pode mudar em nada**.

Sua tarefa é **uma só**: criar, no **container server** da Sales, **uma tag
nova** que manda os eventos GA4 também para o Relinq Tracker. Ela roda em
paralelo, sem depender da tag da Meta e sem ser dependência dela. O painel
decide sozinho quais eventos guardar. No GTM, você não filtra nada.

Fale com o usuário em português. Antes de cada ação que muda algo no GTM,
diga em uma linha o que vai fazer.

---

## Limites: nunca atravesse

1. **Nunca publique.** Não clique em "Enviar", "Publicar" nem "Submit", nem
   crie uma versão. Quem publica é o usuário, depois de revisar.
2. **Trabalhe só no container server** ("[SERVER] Relinq..."). Não abra
   para editar, e não altere, o container **web** nem qualquer outro
   container ou conta.
3. **Não altere, renomeie, pause, mova nem exclua nada que já existe.**
   Isso vale para tags, acionadores, variáveis, clientes, modelos, pastas,
   transformações e configurações do container. Isso inclui a tag da Meta e
   o acionador "Todos os Eventos - GA4". O acionador pode ser **selecionado**
   na tag nova, mas não editado.
4. **Só crie itens novos**, e só estes:
   - 1 tag: `Relinq Tracker - Painel (HTTP)`
   - as variáveis de "Dados do evento" que faltarem, com nome começando por
     `Relinq Tracker - `
   - no máximo 1 acionador `Relinq Tracker - GA4 só Sales`, e só no caso
     descrito no passo 3
5. **Não use sequenciamento de tags.** Na tag nova, deixe vazio "disparar
   uma tag antes/depois". Nenhuma tag existente pode passar a depender
   dela.
6. **Não mexa em usuários, permissões, ambientes, domínio do servidor nem
   configurações do container ou da conta.**
7. **Não instale modelos da galeria** sem o usuário aprovar (ver
   "Pontos de parada").
8. **Não digite, copie, leia nem mostre o segredo.** O valor do header
   `x-gtm-secret` é digitado pelo próprio usuário.
9. **No teste, só navegue.** No site da Sales, não envie formulário, não
   clique em botão de cadastro, compra ou checkout, e não gere lead.
   Lead e compra de teste iriam para a Meta e para o CRM como se fossem
   reais. Só abra páginas.
10. **Trabalhe num espaço de trabalho novo**, nunca no "Default Workspace".
11. Na dúvida, **pare e pergunte**. Não improvise no GTM.

## Pontos de parada: pare e pergunte ao usuário

- Antes de começar, confirme com o usuário as duas coisas abaixo. Se alguma
  resposta for "não", **não comece**:
  - "O código novo do Relinq Tracker já está em produção na Vercel (a
    versão que descarta o `page_view` do GTM)?"
  - "A LP `relinq-sales` está cadastrada no painel, na tela /sites?"
- Se o container server não tiver um modelo de tag para requisição HTTP
  (procure em Modelos → Modelos de tag por algo como "HTTP Request" ou
  "Solicitação HTTP"). Mostre ao usuário o modelo que pretende usar, com
  nome e autor, e espere a aprovação.
- Se não encontrar o acionador "Todos os Eventos - GA4".
- Se o container receber eventos de **outros sites além da Sales**, ou se
  você não tiver certeza. Ver o passo 3.
- Se algo na tela não bater com estas instruções.
- Se qualquer tag existente mudar de comportamento no Preview.

---

## Passo a passo

### 1. Espaço de trabalho

No container server, crie um espaço de trabalho chamado
`Relinq Tracker - tag do painel`. Faça tudo dentro dele.

### 2. Variáveis

São necessárias quatro informações de cada evento. Para cada uma, procure
uma variável que já exista e use essa. Só crie uma nova se não existir
nenhuma:

| Campo | O que é | Se precisar criar |
|---|---|---|
| nome do evento | variável integrada "Event Name" / "Nome do evento" | ative a integrada (Variáveis → Configurar). Isso não altera nada existente |
| URL da página | dados do evento `page_location` | tipo "Dados do evento", caminho `page_location`, nome `Relinq Tracker - page_location` |
| Client ID | dados do evento `client_id` | tipo "Dados do evento", caminho `client_id`, nome `Relinq Tracker - client_id` |
| user-agent | dados do evento `user_agent` | tipo "Dados do evento", caminho `user_agent`, nome `Relinq Tracker - user_agent` |

Não edite variáveis existentes, nem para "melhorar".

### 3. Acionador

Pergunte ao usuário: **"Este container server recebe eventos só da Relinq
Sales, ou também de outros sites?"**

- **Só da Sales:** use o acionador existente **"Todos os Eventos - GA4"**,
  só selecionando ele na tag.
- **Outros sites também (ou ele não sabe):** abra o acionador "Todos os
  Eventos - GA4" **só para ler** as condições dele, sem salvar nada. Depois
  crie um acionador **novo** chamado `Relinq Tracker - GA4 só Sales`, com
  as mesmas condições e mais esta: a variável da URL da página **contém**
  `relinqsales.com.br`. Mostre as condições ao usuário antes de salvar.

### 4. Tag

Crie a tag `Relinq Tracker - Painel (HTTP)` com o modelo de requisição
HTTP:

- **Método:** POST
- **URL:** `https://relinq-tracker.vercel.app/api/track`
- **Headers:**
  - `Content-Type`: `application/json`
  - `x-gtm-secret`: **pare aqui e peça ao usuário para digitar o valor**.
    Não leia nem repita o que ele digitar.
- **Corpo (JSON).** Use os nomes reais das variáveis do passo 2:
  ```json
  {
    "site": "relinq-sales",
    "evento": "{{Event Name}}",
    "pagina": "{{Relinq Tracker - page_location}}",
    "visitor_id": "{{Relinq Tracker - client_id}}",
    "user_agent": "{{Relinq Tracker - user_agent}}"
  }
  ```
  `site` é o texto fixo `relinq-sales`. Se o modelo usar uma tabela de
  chave/valor em vez de JSON livre, preencha as mesmas 5 chaves.
- **Tempo limite da requisição** (se o modelo tiver essa opção): 3000 ms.
- **Acionador:** o do passo 3.
- **Sequenciamento de tags:** vazio. **Consentimento:** padrão, sem mudar.
- Nenhuma outra opção marcada (logs, armazenamento, cookies).

Salve. Antes de testar, mostre ao usuário um resumo da tag.

### 5. Teste no Preview (sem publicar)

1. Clique em **Visualizar** (Preview) no container server.
2. Em outra aba do mesmo navegador, abra `https://relinqsales.com.br/` e
   navegue por 1 ou 2 páginas. **Só navegue** (limite 9).
3. No debug do server, para cada evento `page_view`:
   - A tag `Relinq Tracker - Painel (HTTP)` disparou.
   - A requisição para `/api/track` voltou com status **204**. Isso é o
     certo: o painel recebe o evento e descarta o `page_view`, porque a
     visita já vem do tracker.
   - **401** = o segredo digitado na tag não bate com o da Vercel. Pare e
     avise.
   - **201** num `page_view` = problema: o código novo não está em
     produção. Pare e avise.
   - **404** = a LP `relinq-sales` não está cadastrada no painel. Pare e
     avise.
   - **5xx**, timeout ou erro = pare e avise.
   - A **tag da Meta** disparou nesse mesmo evento, com o mesmo status de
     sempre. Se ela falhou ou sumiu, pare e avise.
4. Saia do Preview.

### 6. Relatório final para o usuário

Informe:
- o nome do espaço de trabalho;
- o que foi criado: tag, variáveis novas e, se houver, o acionador novo;
- o status da tag nova nos eventos que você viu;
- se a tag da Meta continuou normal;
- que **nada foi publicado**. A publicação fica com o usuário: em
  "Enviar", com o nome de versão `Relinq Tracker - tag do painel`.

## Se algo der errado

Não tente consertar mexendo em itens existentes. Pare e explique o que viu.
Se o usuário pedir para desfazer, descarte o **espaço de trabalho**
`Relinq Tracker - tag do painel` inteiro. Isso apaga só o que foi criado
nele, sem tocar no que está publicado.
