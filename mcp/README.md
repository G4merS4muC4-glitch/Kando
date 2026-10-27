# MCP do Kando

Servidor MCP local que deixa o **Claude Code** e o **Hermes** usarem o Kando: consultar campanhas e cards, criar e editar conteúdos (roteiro, teleprompter, legenda), mudar etapa, marcar como postado, ver e lançar horas e controlar o timer. Usa o seu login do Kando, então só vê e altera o que você já pode no app. Tudo o que ele grava aparece na hora para quem está com o app aberto.

## Primeira vez

```
cd mcp
npm install
node entrar.ts
```

O `entrar.ts` acha sozinho o Supabase do Kando, pede seu e-mail e sua senha (a senha não aparece nem é guardada) e cria uma sessão para cada cliente (`claude-code` e `hermes`) em `~/.kando-mcp/`. Se você tiver mais de uma organização, ele pergunta qual usar por padrão.

Depois, reinicie o Claude Code e o Hermes.

Para conferir: `node testar.ts` liga o servidor e chama as ferramentas de leitura.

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

## Como grava

O quadro de cada organização é um documento só. O MCP lê, aplica a mudança e grava **apenas se ninguém salvou no meio**; se o app salvou, ele relê e aplica de novo. O timer segue o mesmo protocolo dos aparelhos (`lib/sincroniaTimer.ts`): iniciar ou parar pelo Claude aparece no app aberto em qualquer aparelho.

## Sessão expirada ou troca de conta

Rode `node entrar.ts` de novo. Para desconectar, apague a pasta `~/.kando-mcp`.
