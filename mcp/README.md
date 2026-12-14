# MCP do Kando

Servidor MCP local que deixa o **Claude Code** e o **Hermes** usarem o Kando: consultar campanhas e cards, criar e editar conteúdos (roteiro, teleprompter, legenda), mudar etapa, marcar como postado, ver e lançar horas, controlar o timer e cuidar do **Mapa de Ideias** (criar, avaliar, criticar, ligar ideias e transformar a aprovada em card). Usa o seu login do Kando, então só vê e altera o que você já pode no app. Tudo o que ele grava aparece na hora para quem está com o app aberto.

## Primeira vez

```
cd mcp
npm install
node entrar.ts
```

O `entrar.ts` acha sozinho o Supabase do Kando, pede seu e-mail e sua senha (a senha não aparece nem é guardada) e cria uma sessão para cada cliente (`claude-code` e `hermes`) em `~/.kando-mcp/`. Se você tiver mais de uma organização, ele pergunta qual usar por padrão.

Depois, reinicie o Claude Code e o Hermes.

Para conferir: `node testar.ts` confere as regras do Mapa de Ideias (em memória, sem rede), liga o servidor e chama as ferramentas de leitura. Com `node testar.ts --ideias` ele também faz um ciclo de escrita de verdade que não deixa rastro: cria duas ideias de teste, edita, comenta, liga, desliga e exclui as duas.

## Onde está registrado

- **Claude Code**: `claude mcp add --scope user kando -- node <pasta>/mcp/servidor.ts --perfil claude-code`
- **Hermes**: bloco `kando` em `mcp_servers` do `%LOCALAPPDATA%\hermes\config.yaml` (perfil `hermes`).

Cada cliente tem a sua sessão: o Supabase troca o token a cada renovação, e dois programas dividindo o mesmo token derrubariam o login um do outro.

## Ferramentas

| Grupo | Ferramentas |
|---|---|
| Consulta | `listar_organizacoes`, `listar_campanhas`, `listar_cards`, `ver_card`, `prazos` |
| Criar e editar | `criar_cards` (vários de uma vez), `editar_card` |
| Mover e postar | `mover_card`, `marcar_postado` |
| Horas e timer | `resumo_horas`, `listar_registros`, `lancar_horas`, `status_timer`, `iniciar_timer`, `anotar_no_timer`, `parar_timer` |
| Mapa de Ideias: consulta | `listar_ideias`, `ver_ideia`, `vetos`, `sugerir_combinacoes` |
| Mapa de Ideias: criar e avaliar | `criar_ideias` (várias de uma vez), `editar_ideia`, `avaliar_ideia`, `comentar_ideia` |
| Mapa de Ideias: decidir e ligar | `mudar_status_ideia`, `ligar_ideias`, `desligar_ideias`, `ideia_para_card`, `excluir_ideia` |

## Mapa de Ideias

É o banco de ideias de conteúdo (tela `/ideias` do app). A IA mapeia, dá nota e critica; a pessoa aprova ou descarta, de preferência pelo celular, na Revisão rápida. A ideia aprovada vira card.

O caminho normal de uma sessão de mapeamento:

1. `vetos`: o que já foi descartado e por quê. Tema vetado não se repropõe.
2. `listar_ideias`: o que já existe, para não repetir.
3. `criar_ideias`: as novas, em lote, com título (o gancho), marca, formatos, tema, pilar, resumo, fontes e janela.
4. `avaliar_ideia`: as 4 notas de 1 a 5 (força, democrático, esforço, urgência), o teste do seguidor em uma frase e a justificativa. A ideia passa de Nova para Em análise.
5. `sugerir_combinacoes` e `ligar_ideias`: pares com o mesmo tema ou pilar que podem virar uma peça só.
6. Depois que a pessoa aprovar no app: `ideia_para_card`.

Regras que o servidor aplica (as mesmas da tela, em `lib/ideias.ts`):

- **Descartar exige motivo.** O motivo vira veto.
- **Descartada não volta pela IA.** Só uma pessoa tira uma ideia de Descartada, no app.
- **Virar card não duplica.** Chamar `ideia_para_card` de novo devolve o card que já existe. Sem campanha informada, o card vai para a campanha geral da marca, na etapa inicial.
- **Só ideia Nova se exclui.** As outras se descartam, para o histórico ficar.
- **Comentário só acrescenta.** Os comentários vindos do MCP aparecem com o selo "IA".
- **`editar_ideia` com `""`** limpa um campo opcional (tema, pilar, teste do seguidor, janela, origem, referência).

As ideias ficam numa linha própria (`ideias:<org>`) da tabela `boards`, fora do quadro principal. O SQL está em `supabase/ideias.sql`.

## Como grava

O quadro de cada organização é um documento só (e o Mapa de Ideias, outro). O MCP lê, aplica a mudança e grava **apenas se ninguém salvou no meio**; se o app salvou, ele relê e aplica de novo. O timer segue o mesmo protocolo dos aparelhos (`lib/sincroniaTimer.ts`): iniciar ou parar pelo Claude aparece no app aberto em qualquer aparelho.

## Sessão expirada ou troca de conta

Rode `node entrar.ts` de novo. Para desconectar, apague a pasta `~/.kando-mcp`.
