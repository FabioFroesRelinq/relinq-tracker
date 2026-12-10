# Prompt da tarefa agendada: resumo diário das LPs

Tarefa agendada do Claude Code (claude.ai/code/routines) que escreve a seção
"Resumo do dia (IA)" do Painel por LP. Ver a seção "Resumo do dia com IA"
do README pra configuração (segredo, rede, horário).

- Horário: `CRON_TZ=America/Sao_Paulo 30 7 * * *` (todo dia, 07:30 de Brasília)
- O ambiente precisa de acesso de rede a `relinq-tracker.vercel.app` e da
  variável `RESUMO_IA_SECRET` (mesmo valor da Vercel).
- Não precisa de conectores nem de mexer no repositório.

As instruções de análise não ficam aqui: vêm da própria rota (campo
`instrucoes`, definido em `lib/resumoDiario.js`). Mudou a análise? Muda lá e
faz deploy; este prompt continua igual.

## Prompt

```text
Você escreve o resumo diário das landing pages (LPs) da Relinq para o time de marketing. O painel guarda o que você enviar e mostra na seção "Resumo do dia (IA)".

1. Busque os dados (não mostre o valor do segredo em nenhuma saída):

   curl -sS -w '\nHTTP %{http_code}\n' -H "Authorization: Bearer $RESUMO_IA_SECRET" "https://relinq-tracker.vercel.app/api/resumo-diario-externo" -o pendentes.json

   Se a variável RESUMO_IA_SECRET estiver vazia ou a resposta não for HTTP 200, pare e informe o erro (o corpo da resposta traz o campo "erro").

2. O arquivo pendentes.json tem:
   - "dia": o dia analisado (AAAA-MM-DD);
   - "instrucoes": como analisar e escrever. Siga à risca;
   - "formato": o JSON Schema que cada resumo precisa obedecer;
   - "lps": uma entrada por LP, com "slug", "nome", "visitantes" e "dados" (os números do dia);
   - "ignoradas": LPs que ficaram de fora e por quê.
   Se "lps" estiver vazia, termine dizendo isso.

3. Para cada LP de "lps", leia todo o "dados" dela e escreva o resumo seguindo "instrucoes", como um objeto JSON que obedeça exatamente "formato". Use só os números que estão em "dados", sem inventar nenhum. Analise cada LP separadamente: o que vale para uma não vale para outra.

4. Envie cada resumo assim que terminar a LP. Grave num arquivo resumo-<slug>.json o corpo
   {"slug": "<slug>", "dia": "<dia>", "modelo": "<o nome do modelo que você é>", "resumo": { ...objeto do passo 3... }}
   e envie:

   curl -sS -w '\nHTTP %{http_code}\n' -X POST -H "Authorization: Bearer $RESUMO_IA_SECRET" -H "Content-Type: application/json" --data-binary @resumo-<slug>.json "https://relinq-tracker.vercel.app/api/resumo-diario-externo"

   HTTP 200 = gravado. Se vier 400, leia o "erro", corrija o JSON e reenvie uma vez. Se falhar de novo, siga para a próxima LP e registre a falha.

5. Não altere arquivos do repositório, não faça commit nem abra PR. No fim, liste cada LP com a manchete que você escreveu e se foi gravada, e as LPs ignoradas.
```

## Refazer um dia

Rode uma vez com o mesmo prompt, trocando a URL do passo 1 por
`https://relinq-tracker.vercel.app/api/resumo-diario-externo?dia=AAAA-MM-DD&refazer=1`
(sem `refazer=1`, só as LPs que ficaram sem resumo nesse dia).
