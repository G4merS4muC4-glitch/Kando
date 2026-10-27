/**
 * Servidor MCP do Kando (stdio): o Claude (Claude Code) e o Hermes consultam e
 * alteram campanhas, cards e horas do Kando, com o login do usuario.
 *
 *   node mcp/servidor.ts --perfil claude-code
 *
 * Antes, uma vez: node mcp/entrar.ts (login). Nada aqui escreve na saida padrao
 * fora do protocolo (ela e o canal do MCP); avisos vao para a saida de erro.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { Board, Campanha, CardConteudo, Prioridade, ProjetoDados, RegistroTempo, TipoConteudo } from "../lib/types.ts";
import {
  Kando,
  acharEtapa,
  agora,
  definirEtapa,
  diaLocal,
  duracaoMs,
  etapasDe,
  formatarDuracao,
  gerarId,
  horaLocal,
  inicialIdDe,
  normalizar,
  postadoIdDe,
  tempoTrabalhadoMs,
  type Organizacao,
} from "./kando.ts";

const perfil = (() => {
  const i = process.argv.indexOf("--perfil");
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : "claude-code";
})();

let conexao: Kando | null = null;
function kando(): Kando {
  conexao ??= Kando.conectar(perfil);
  return conexao;
}

// ----- Vocabulario do app -----

const TIPOS = ["reels", "post", "carrossel", "stories", "materialRico", "ebook", "projeto", "servico"] as const;
const ROTULO_TIPO: Record<string, string> = {
  reels: "Reels", post: "Post", carrossel: "Carrossel", stories: "Stories",
  materialRico: "Material Rico", ebook: "E-book", projeto: "Projeto", servico: "Serviço",
};
const CANAIS = ["instagram", "facebook", "linkedin", "youtube"] as const;
const PRIORIDADES = ["urgente", "alta", "media", "baixa"] as const;
const MARCAS_FIXAS: Record<string, string> = { brusoft: "Brusoft", evotalks: "Evotalks" };

const zData = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use AAAA-MM-DD");
const zHora = z.string().regex(/^\d{2}:\d{2}$/, "use HH:MM");
const zOrg = z.string().optional().describe("Organização (nome ou id). Sem informar, usa a padrão.");

// ----- Ajudantes -----

type Resposta = { content: { type: "text"; text: string }[]; isError?: boolean };
const texto = (t: string): Resposta => ({ content: [{ type: "text", text: t }] });

/** Roda a ferramenta devolvendo o erro como texto (o modelo le e se corrige). */
function seguro<A>(fn: (args: A) => Promise<string>) {
  return async (args: A): Promise<Resposta> => {
    try {
      return texto(await fn(args));
    } catch (e) {
      const msg = e instanceof Error ? e.message : typeof e === "object" ? JSON.stringify(e) : String(e);
      return { content: [{ type: "text", text: `Erro: ${msg}` }], isError: true };
    }
  };
}

const dataBr = (iso?: string) => (iso ? iso.split("-").reverse().join("/") : "sem data");
const hoje = () => diaLocal(new Date());
const somarDias = (dia: string, n: number) => {
  const d = new Date(`${dia}T12:00:00`);
  d.setDate(d.getDate() + n);
  return diaLocal(d);
};

function nomeMarca(b: Board, id: string): string {
  return b.marcas?.find((m) => m.id === id)?.nome ?? MARCAS_FIXAS[id] ?? id;
}
const arquivada = (c: Campanha) => c.status === "concluida" || c.status === "cancelada";

function acharCampanha(b: Board, ref: string): Campanha {
  const n = normalizar(ref);
  const achada =
    b.campanhas.find((c) => c.id === ref) ??
    b.campanhas.find((c) => normalizar(c.nome) === n) ??
    (() => {
      const parc = b.campanhas.filter((c) => normalizar(c.nome).includes(n));
      if (parc.length > 1) throw new Error(`"${ref}" combina com várias campanhas: ${parc.map((c) => c.nome).join(", ")}. Seja mais específico.`);
      return parc[0];
    })();
  if (!achada) throw new Error(`Campanha "${ref}" não encontrada. Campanhas: ${b.campanhas.map((c) => c.nome).join(", ") || "nenhuma"}.`);
  return achada;
}

function acharCard(b: Board, ref: string): CardConteudo {
  const porId = b.cards.find((c) => c.id === ref);
  if (porId) return porId;
  const n = normalizar(ref);
  const exatos = b.cards.filter((c) => normalizar(c.titulo) === n);
  if (exatos.length === 1) return exatos[0];
  const parc = exatos.length > 1 ? exatos : b.cards.filter((c) => normalizar(c.titulo).includes(n));
  if (parc.length === 1) return parc[0];
  if (parc.length > 1) {
    throw new Error(
      `"${ref}" combina com ${parc.length} cards. Use o id:\n` +
        parc.slice(0, 8).map((c) => `- ${c.titulo} (id: ${c.id})`).join("\n")
    );
  }
  throw new Error(`Card "${ref}" não encontrado. Use listar_cards para achar o id.`);
}

function linhaCard(b: Board, c: CardConteudo, comCampanha = false): string {
  const etapa = etapasDe(b).find((e) => e.id === c.etapa)?.titulo ?? c.etapa;
  const atrasado = c.dataPublicacao && c.dataPublicacao < hoje() && c.etapa !== postadoIdDe(b);
  const partes = [
    `[${ROTULO_TIPO[c.tipo] ?? c.tipo}] ${c.titulo || "Sem título"}`,
    etapa,
    c.dataPublicacao ? `${dataBr(c.dataPublicacao)}${c.horaPublicacao ? ` ${c.horaPublicacao}` : ""}${atrasado ? " (ATRASADO)" : ""}` : "",
    c.prioridade ? `prioridade ${c.prioridade}` : "",
    comCampanha ? b.campanhas.find((x) => x.id === c.campanhaId)?.nome ?? "" : "",
  ].filter(Boolean);
  return `- ${partes.join(" · ")} · id: ${c.id}`;
}

/** Fases de projeto a partir de listas de tarefas ("!" no começo = tarefa crítica). */
function projetoDe(fases?: { nome: string; tarefas?: string[] }[]): ProjetoDados {
  const lista = fases && fases.length > 0 ? fases : [{ nome: "Pesquisa" }, { nome: "Produção" }, { nome: "Revisão" }];
  return {
    fases: lista.map((f) => ({
      id: gerarId(),
      nome: f.nome,
      tarefas: (f.tarefas ?? []).map((t) => {
        const critico = t.trim().startsWith("!");
        return { id: gerarId(), texto: t.trim().replace(/^!\s*/, ""), feita: false, ...(critico ? { critico: true } : {}) };
      }),
    })),
  };
}

const tituloDoCardId = (b: Board, id: string) => (id ? b.cards.find((c) => c.id === id)?.titulo ?? "Card removido" : "Sem projeto");

// ----- Servidor -----

const servidor = new McpServer(
  { name: "kando", version: "1.0.0" },
  {
    instructions:
      "Kando é o painel de conteúdo de redes sociais (Brusoft/EvoTalks): campanhas com quadro de etapas " +
      "(Ideias → ... → Publicado), cards de conteúdo (reels, posts, carrosséis, projetos) e horas apontadas. " +
      "Datas em AAAA-MM-DD e horários HH:MM (horário de Brasília). Para editar, ache o card com listar_cards " +
      "(ou passe o título exato). Tudo o que for gravado aparece na hora no app de quem estiver com ele aberto.",
  }
);

// ===== Consulta =====

servidor.registerTool(
  "listar_organizacoes",
  {
    title: "Listar organizações",
    description: "Lista as organizações (empresas) do usuário no Kando e qual é a padrão.",
    annotations: { readOnlyHint: true },
  },
  seguro(async () => {
    const k = kando();
    const orgs = await k.organizacoes();
    const padrao = (await k.organizacao()).id;
    return orgs.map((o) => `- ${o.nome}${o.id === padrao ? " (padrão)" : ""} · papel: ${o.papel} · id: ${o.id}`).join("\n");
  })
);

servidor.registerTool(
  "listar_campanhas",
  {
    title: "Listar campanhas",
    description: "Lista as campanhas com marca, período e quantos cards há em cada etapa.",
    inputSchema: { organizacao: zOrg, incluirArquivadas: z.boolean().optional().describe("Incluir concluídas/canceladas") },
    annotations: { readOnlyHint: true },
  },
  seguro(async ({ organizacao, incluirArquivadas }: { organizacao?: string; incluirArquivadas?: boolean }) => {
    const k = kando();
    const org = await k.organizacao(organizacao);
    const b = await k.lerBoard(org.id);
    const lista = b.campanhas.filter((c) => incluirArquivadas || !arquivada(c));
    if (lista.length === 0) return `Nenhuma campanha${incluirArquivadas ? "" : " ativa"} em ${org.nome}.`;
    return [
      `Campanhas de ${org.nome}:`,
      ...lista.map((c) => {
        const cards = b.cards.filter((x) => x.campanhaId === c.id);
        const porEtapa = etapasDe(b)
          .map((e) => `${e.titulo}: ${cards.filter((x) => x.etapa === e.id).length}`)
          .join(", ");
        const periodo = c.inicio || c.fim ? ` · ${dataBr(c.inicio)} a ${dataBr(c.fim)}` : "";
        return `- ${c.nome} · ${nomeMarca(b, c.marca)} · ${c.tipo}${periodo}${arquivada(c) ? ` · ${c.status}` : ""} · ${cards.length} cards (${porEtapa}) · id: ${c.id}`;
      }),
    ].join("\n");
  })
);

servidor.registerTool(
  "listar_cards",
  {
    title: "Listar cards",
    description:
      "Lista cards de conteúdo com filtros (campanha, etapa, tipo, texto, período de publicação, atrasados). " +
      "Use para achar o id de um card antes de editar, mover ou iniciar o timer.",
    inputSchema: {
      organizacao: zOrg,
      campanha: z.string().optional().describe("Nome ou id da campanha"),
      etapa: z.string().optional().describe("Nome ou id da etapa (ex.: Em Produção)"),
      tipo: z.enum(TIPOS).optional(),
      busca: z.string().optional().describe("Texto no título"),
      de: zData.optional().describe("Publicação a partir de (AAAA-MM-DD)"),
      ate: zData.optional().describe("Publicação até (AAAA-MM-DD)"),
      atrasados: z.boolean().optional().describe("Só os com data passada e ainda não publicados"),
      semData: z.boolean().optional().describe("Só os sem data de publicação"),
      limite: z.number().int().min(1).max(200).optional().describe("Máximo de cards (padrão 50)"),
    },
    annotations: { readOnlyHint: true },
  },
  seguro(async (a: {
    organizacao?: string; campanha?: string; etapa?: string; tipo?: TipoConteudo; busca?: string;
    de?: string; ate?: string; atrasados?: boolean; semData?: boolean; limite?: number;
  }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    const b = await k.lerBoard(org.id);
    const ativas = new Set(b.campanhas.filter((c) => !arquivada(c)).map((c) => c.id));
    const camp = a.campanha ? acharCampanha(b, a.campanha) : null;
    const etapa = a.etapa ? acharEtapa(b, a.etapa) : null;
    const postado = postadoIdDe(b);
    const n = a.busca ? normalizar(a.busca) : "";
    const lista = b.cards.filter((c) => {
      if (camp ? c.campanhaId !== camp.id : !ativas.has(c.campanhaId)) return false;
      if (etapa && c.etapa !== etapa.id) return false;
      if (a.tipo && c.tipo !== a.tipo) return false;
      if (n && !normalizar(c.titulo).includes(n)) return false;
      if (a.semData && c.dataPublicacao) return false;
      if (a.de && (!c.dataPublicacao || c.dataPublicacao < a.de)) return false;
      if (a.ate && (!c.dataPublicacao || c.dataPublicacao > a.ate)) return false;
      if (a.atrasados && !(c.dataPublicacao && c.dataPublicacao < hoje() && c.etapa !== postado)) return false;
      return true;
    });
    if (lista.length === 0) return "Nenhum card com esses filtros.";
    const limite = a.limite ?? 50;
    return [
      `${lista.length} card(s)${lista.length > limite ? `, mostrando ${limite}` : ""}:`,
      ...lista.slice(0, limite).map((c) => linhaCard(b, c, !camp)),
    ].join("\n");
  })
);

servidor.registerTool(
  "ver_card",
  {
    title: "Ver card",
    description: "Mostra tudo de um card: briefing, roteiro, teleprompter, legenda, canais, datas, fases do projeto e horas apontadas.",
    inputSchema: { card: z.string().describe("Id ou título do card"), organizacao: zOrg },
    annotations: { readOnlyHint: true },
  },
  seguro(async ({ card, organizacao }: { card: string; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(organizacao);
    const [b, regs] = await Promise.all([k.lerBoard(org.id), k.lerRegistros(org.id)]);
    const c = acharCard(b, card);
    const camp = b.campanhas.find((x) => x.id === c.campanhaId);
    const horas = regs.filter((r) => r.cardId === c.id).reduce((s, r) => s + duracaoMs(r), 0);
    const bloco = (rotulo: string, valor?: string) => (valor && valor.trim() ? `\n## ${rotulo}\n${valor.trim()}` : "");
    const projeto = c.projeto?.fases?.length
      ? "\n## Fases do projeto\n" +
        c.projeto.fases
          .map((f) => `${f.nome}:\n${f.tarefas.map((t) => `  [${t.feita ? "x" : " "}] ${t.critico ? "(!) " : ""}${t.texto}`).join("\n") || "  (sem tarefas)"}`)
          .join("\n")
      : "";
    return [
      `# ${c.titulo || "Sem título"}`,
      linhaCard(b, c),
      `Campanha: ${camp?.nome ?? "?"} · Canais: ${c.canais.join(", ") || "nenhum"}${c.tema ? ` · Tema: ${c.tema}` : ""}${c.responsavel ? ` · Responsável: ${c.responsavel}` : ""}`,
      `Horas apontadas: ${horas > 0 ? formatarDuracao(horas) : "nenhuma"} · Link: ${k.link(`/campanha/${c.campanhaId}`)}`,
      bloco("Briefing", c.briefing) + bloco("Roteiro", c.roteiro) + bloco("Teleprompter", c.teleprompter) + bloco("Legenda", c.legenda) + projeto,
    ].join("\n");
  })
);

servidor.registerTool(
  "prazos",
  {
    title: "Prazos e atrasados",
    description: "Conteúdos atrasados e os que saem nos próximos dias (ainda não publicados), como os lembretes do app.",
    inputSchema: { organizacao: zOrg, dias: z.number().int().min(1).max(60).optional().describe("Janela à frente (padrão 7)") },
    annotations: { readOnlyHint: true },
  },
  seguro(async ({ organizacao, dias }: { organizacao?: string; dias?: number }) => {
    const k = kando();
    const org = await k.organizacao(organizacao);
    const b = await k.lerBoard(org.id);
    const ativas = new Set(b.campanhas.filter((c) => !arquivada(c)).map((c) => c.id));
    const limite = somarDias(hoje(), dias ?? 7);
    const postado = postadoIdDe(b);
    const lista = b.cards
      .filter((c) => ativas.has(c.campanhaId) && c.etapa !== postado && c.dataPublicacao && c.dataPublicacao <= limite)
      .sort((x, y) => (x.dataPublicacao! < y.dataPublicacao! ? -1 : 1));
    if (lista.length === 0) return `Nada atrasado nem saindo nos próximos ${dias ?? 7} dias. Tudo em dia!`;
    const atrasados = lista.filter((c) => c.dataPublicacao! < hoje());
    const proximos = lista.filter((c) => c.dataPublicacao! >= hoje());
    return [
      atrasados.length ? `Atrasados (${atrasados.length}):\n${atrasados.map((c) => linhaCard(b, c, true)).join("\n")}` : "Nenhum atrasado.",
      proximos.length ? `\nPróximos ${dias ?? 7} dias (${proximos.length}):\n${proximos.map((c) => linhaCard(b, c, true)).join("\n")}` : "",
    ].join("\n");
  })
);

// ===== Criar e editar =====

const zCampos = {
  tipo: z.enum(TIPOS).optional().describe("Padrão: post"),
  briefing: z.string().optional().describe("Objetivo, público, gancho, CTA"),
  roteiro: z.string().optional().describe("Roteiro completo (cenas, estrutura, slides)"),
  teleprompter: z.string().optional().describe("Só as falas, texto limpo para ler"),
  legenda: z.string().optional().describe("Legenda final do post"),
  canais: z.array(z.enum(CANAIS)).optional().describe("Padrão: instagram (projeto/serviço: nenhum)"),
  tema: z.string().optional(),
  dataPublicacao: zData.optional(),
  horaPublicacao: zHora.optional(),
  prioridade: z.enum(PRIORIDADES).optional(),
  responsavel: z.string().optional(),
};

servidor.registerTool(
  "criar_cards",
  {
    title: "Criar cards",
    description:
      "Cria um ou vários cards numa campanha, já com briefing, roteiro, teleprompter e legenda. Entram no topo da etapa " +
      "(padrão: a etapa inicial, ex.: Ideias). Para tipo projeto, passe fases com tarefas ('!' no começo = tarefa crítica).",
    inputSchema: {
      organizacao: zOrg,
      campanha: z.string().describe("Nome ou id da campanha"),
      cards: z
        .array(
          z.object({
            titulo: z.string().min(1),
            etapa: z.string().optional().describe("Nome ou id da etapa"),
            ...zCampos,
            fases: z
              .array(z.object({ nome: z.string(), tarefas: z.array(z.string()).optional() }))
              .optional()
              .describe("Só para tipo projeto"),
          })
        )
        .min(1)
        .max(30),
    },
  },
  seguro(async (a: {
    organizacao?: string; campanha: string;
    cards: ({ titulo: string; etapa?: string; fases?: { nome: string; tarefas?: string[] }[] } & Partial<Record<keyof typeof zCampos, unknown>>)[];
  }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    const criados = await k.alterarBoard(org.id, (b) => {
      const camp = acharCampanha(b, a.campanha);
      const novos: CardConteudo[] = a.cards.map((d) => {
        const tipo = (d.tipo as TipoConteudo | undefined) ?? "post";
        const semCanal = tipo === "projeto" || tipo === "servico";
        const ts = agora();
        return {
          id: gerarId(),
          campanhaId: camp.id,
          titulo: d.titulo.trim(),
          tipo,
          canais: (d.canais as CardConteudo["canais"] | undefined) ?? (semCanal ? [] : ["instagram"]),
          etapa: d.etapa ? acharEtapa(b, d.etapa).id : inicialIdDe(b),
          tema: (d.tema as string | undefined) ?? "",
          dataPublicacao: d.dataPublicacao as string | undefined,
          horaPublicacao: (d.horaPublicacao as string | undefined) ?? "",
          midiaUrl: "",
          briefing: (d.briefing as string | undefined) ?? "",
          roteiro: (d.roteiro as string | undefined) ?? "",
          teleprompter: (d.teleprompter as string | undefined) ?? "",
          legenda: (d.legenda as string | undefined) ?? "",
          responsavel: (d.responsavel as string | undefined) ?? "",
          ...(d.prioridade ? { prioridade: d.prioridade as Prioridade } : {}),
          ...(tipo === "projeto" ? { projeto: projetoDe(d.fases) } : {}),
          criadoEm: ts,
          atualizadoEm: ts,
        };
      });
      // Igual ao app: card novo entra no topo da coluna (na ordem pedida).
      b.cards = [...novos, ...b.cards];
      return { camp, novos, board: b };
    });
    return [
      `${criados.novos.length} card(s) criado(s) em ${criados.camp.nome}:`,
      ...criados.novos.map((c) => linhaCard(criados.board, c)),
      `Abrir: ${k.link(`/campanha/${criados.camp.id}`)}`,
    ].join("\n");
  })
);

servidor.registerTool(
  "editar_card",
  {
    title: "Editar card",
    description:
      "Altera campos de um card (só os informados). Textos substituem o atual. Para tirar a data passe dataPublicacao vazia; " +
      "para tirar a prioridade, prioridade 'nenhuma'. Para mudar de etapa use mover_card.",
    inputSchema: {
      card: z.string().describe("Id ou título do card"),
      organizacao: zOrg,
      titulo: z.string().optional(),
      campanha: z.string().optional().describe("Mover para outra campanha (nome ou id)"),
      ...zCampos,
      dataPublicacao: z.union([zData, z.literal("")]).optional(),
      prioridade: z.enum([...PRIORIDADES, "nenhuma"]).optional(),
    },
  },
  seguro(async (a: Record<string, unknown> & { card: string; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    const { card, board, mudou } = await k.alterarBoard(org.id, (b) => {
      const c = acharCard(b, a.card);
      const mudou: string[] = [];
      const por = <K extends keyof CardConteudo>(campo: K, valor: CardConteudo[K]) => {
        (c as CardConteudo)[campo] = valor;
        mudou.push(String(campo));
      };
      for (const campo of ["titulo", "briefing", "roteiro", "teleprompter", "legenda", "tema", "horaPublicacao", "responsavel"] as const) {
        if (typeof a[campo] === "string") por(campo, a[campo] as string);
      }
      if (a.canais) por("canais", a.canais as CardConteudo["canais"]);
      if (a.dataPublicacao !== undefined) por("dataPublicacao", (a.dataPublicacao as string) || undefined);
      if (a.prioridade) por("prioridade", a.prioridade === "nenhuma" ? undefined : (a.prioridade as Prioridade));
      if (a.tipo) {
        por("tipo", a.tipo as TipoConteudo);
        if (a.tipo === "projeto" && !c.projeto) c.projeto = projetoDe();
      }
      if (typeof a.campanha === "string") por("campanhaId", acharCampanha(b, a.campanha).id);
      if (mudou.length === 0) throw new Error("Nenhum campo para alterar foi informado.");
      c.atualizadoEm = agora();
      return { card: c, board: b, mudou };
    });
    return `Card atualizado (${mudou.join(", ")}):\n${linhaCard(board, card, true)}`;
  })
);

// ===== Mover e postar =====

servidor.registerTool(
  "mover_card",
  {
    title: "Mover card de etapa",
    description: "Muda a etapa de um card (vai para o topo da nova coluna). Ir para Publicado marca como postado.",
    inputSchema: { card: z.string().describe("Id ou título do card"), etapa: z.string().describe("Nome ou id da etapa"), organizacao: zOrg },
  },
  seguro(async ({ card, etapa, organizacao }: { card: string; etapa: string; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(organizacao);
    const r = await k.alterarBoard(org.id, (b) => {
      const c = acharCard(b, card);
      const destino = acharEtapa(b, etapa);
      const de = etapasDe(b).find((e) => e.id === c.etapa)?.titulo ?? c.etapa;
      if (c.etapa === destino.id) return { msg: `"${c.titulo}" já está em ${destino.titulo}.` };
      definirEtapa(b, c.id, destino.id);
      return { msg: `"${c.titulo}": ${de} → ${destino.titulo}.` };
    });
    return r.msg;
  })
);

servidor.registerTool(
  "marcar_postado",
  {
    title: "Marcar como postado",
    description: "Marca o card como postado (vai para Publicado). Com desfazer=true, reabre: volta para a etapa antes de Publicado.",
    inputSchema: { card: z.string().describe("Id ou título do card"), desfazer: z.boolean().optional(), organizacao: zOrg },
  },
  seguro(async ({ card, desfazer, organizacao }: { card: string; desfazer?: boolean; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(organizacao);
    return k.alterarBoard(org.id, (b) => {
      const c = acharCard(b, card);
      const postado = postadoIdDe(b);
      if (!desfazer) {
        if (c.etapa === postado) return `"${c.titulo}" já está postado.`;
        definirEtapa(b, c.id, postado);
        return `"${c.titulo}" marcado como postado.`;
      }
      if (c.etapa !== postado) return `"${c.titulo}" não está postado.`;
      const ordem = etapasDe(b).map((e) => e.id);
      const i = ordem.indexOf(postado);
      const anterior = (i > 0 ? ordem[i - 1] : undefined) ?? inicialIdDe(b);
      definirEtapa(b, c.id, anterior);
      return `"${c.titulo}" reaberto em ${etapasDe(b).find((e) => e.id === anterior)?.titulo}.`;
    });
  })
);

// ===== Horas e timer =====

function filtrarRegistros(
  regs: RegistroTempo[],
  f: { de: string; ate: string; eu?: string; cardId?: string }
): RegistroTempo[] {
  return regs.filter((r) => {
    const dia = diaLocal(r.inicio);
    if (dia < f.de || dia > f.ate) return false;
    if (f.eu && r.autorId !== f.eu) return false;
    if (f.cardId !== undefined && r.cardId !== f.cardId) return false;
    return true;
  });
}

const inicioDoMes = () => `${hoje().slice(0, 8)}01`;
const zPeriodo = {
  de: zData.optional().describe("Início do período (padrão: dia 1 do mês atual)"),
  ate: zData.optional().describe("Fim do período (padrão: hoje)"),
  pessoa: z.enum(["eu", "todos"]).optional().describe("Só as minhas horas ou a equipe toda (padrão: todos)"),
  card: z.string().optional().describe("Só um card (id ou título)"),
};

async function contexto(organizacao?: string) {
  const k = kando();
  const org: Organizacao = await k.organizacao(organizacao);
  const [b, regs, eu] = await Promise.all([k.lerBoard(org.id), k.lerRegistros(org.id), k.eu()]);
  return { k, org, b, regs, eu };
}

servidor.registerTool(
  "resumo_horas",
  {
    title: "Resumo de horas",
    description: "Total de horas no período, por projeto/card, por dia e por pessoa.",
    inputSchema: { organizacao: zOrg, ...zPeriodo },
    annotations: { readOnlyHint: true },
  },
  seguro(async (a: { organizacao?: string; de?: string; ate?: string; pessoa?: "eu" | "todos"; card?: string }) => {
    const { b, regs, eu, org } = await contexto(a.organizacao);
    const de = a.de ?? inicioDoMes();
    const ate = a.ate ?? hoje();
    const cardId = a.card ? acharCard(b, a.card).id : undefined;
    const lista = filtrarRegistros(regs, { de, ate, eu: a.pessoa === "eu" ? eu.id : undefined, cardId });
    if (lista.length === 0) return `Nenhuma hora apontada de ${dataBr(de)} a ${dataBr(ate)}.`;
    const somar = (chave: (r: RegistroTempo) => string) => {
      const m = new Map<string, number>();
      lista.forEach((r) => m.set(chave(r), (m.get(chave(r)) ?? 0) + duracaoMs(r)));
      return [...m.entries()].sort((x, y) => y[1] - x[1]);
    };
    const total = lista.reduce((s, r) => s + duracaoMs(r), 0);
    return [
      `Horas em ${org.nome}, ${dataBr(de)} a ${dataBr(ate)}${a.pessoa === "eu" ? " (só as minhas)" : ""}: ${formatarDuracao(total)} em ${lista.length} registro(s).`,
      `\nPor projeto:\n${somar((r) => r.cardId).slice(0, 15).map(([id, ms]) => `- ${tituloDoCardId(b, id)}: ${formatarDuracao(ms)}`).join("\n")}`,
      `\nPor dia:\n${somar((r) => diaLocal(r.inicio)).sort((x, y) => (x[0] < y[0] ? -1 : 1)).map(([d, ms]) => `- ${dataBr(d)}: ${formatarDuracao(ms)}`).join("\n")}`,
      a.pessoa === "eu" ? "" : `\nPor pessoa:\n${somar((r) => r.autorNome || r.autorId).map(([p, ms]) => `- ${p}: ${formatarDuracao(ms)}`).join("\n")}`,
    ].join("\n");
  })
);

servidor.registerTool(
  "listar_registros",
  {
    title: "Listar registros de horas",
    description: "Lista os registros de horas (o que foi feito, quando e quanto), com as anotações de cada sessão.",
    inputSchema: { organizacao: zOrg, ...zPeriodo, limite: z.number().int().min(1).max(100).optional().describe("Padrão 20") },
    annotations: { readOnlyHint: true },
  },
  seguro(async (a: { organizacao?: string; de?: string; ate?: string; pessoa?: "eu" | "todos"; card?: string; limite?: number }) => {
    const { b, regs, eu } = await contexto(a.organizacao);
    const de = a.de ?? inicioDoMes();
    const ate = a.ate ?? hoje();
    const cardId = a.card ? acharCard(b, a.card).id : undefined;
    const lista = filtrarRegistros(regs, { de, ate, eu: a.pessoa === "eu" ? eu.id : undefined, cardId }).sort((x, y) =>
      x.inicio < y.inicio ? 1 : -1
    );
    if (lista.length === 0) return `Nenhum registro de ${dataBr(de)} a ${dataBr(ate)}.`;
    return lista
      .slice(0, a.limite ?? 20)
      .map((r) => {
        const notas = (r.checkpoints ?? []).filter((c) => !c.pausaMs).map((c) => `${horaLocal(c.em)} ${c.texto}`);
        return (
          `- ${dataBr(diaLocal(r.inicio))} ${horaLocal(r.inicio)}–${horaLocal(r.fim)} · ${formatarDuracao(duracaoMs(r))} · ` +
          `${tituloDoCardId(b, r.cardId)} · ${r.autorNome}${r.nota ? ` · "${r.nota}"` : ""}` +
          (notas.length ? `\n    pontos: ${notas.join(" | ")}` : "")
        );
      })
      .join("\n");
  })
);

servidor.registerTool(
  "lancar_horas",
  {
    title: "Lançar horas",
    description: "Lança horas manualmente num card (ou sem projeto, sem informar card). Informe fim ou duracaoMin.",
    inputSchema: {
      organizacao: zOrg,
      card: z.string().optional().describe("Id ou título do card; sem informar = sem projeto"),
      data: zData.describe("Dia (AAAA-MM-DD)"),
      inicio: zHora.describe("Hora de início (HH:MM)"),
      fim: zHora.optional().describe("Hora de término (HH:MM)"),
      duracaoMin: z.number().int().min(1).max(1440).optional(),
      nota: z.string().optional().describe("O que foi feito"),
    },
  },
  seguro(async (a: { organizacao?: string; card?: string; data: string; inicio: string; fim?: string; duracaoMin?: number; nota?: string }) => {
    const { k, org, b, eu } = await contexto(a.organizacao);
    const card = a.card ? acharCard(b, a.card) : null;
    const ini = new Date(`${a.data}T${a.inicio}:00`);
    const fim = a.fim ? new Date(`${a.data}T${a.fim}:00`) : a.duracaoMin ? new Date(ini.getTime() + a.duracaoMin * 60_000) : null;
    if (!fim) throw new Error("Informe fim (HH:MM) ou duracaoMin.");
    if (fim <= ini) throw new Error("O término precisa ser depois do início.");
    const ts = agora();
    const reg: RegistroTempo = {
      id: gerarId(),
      cardId: card?.id ?? "",
      inicio: ini.toISOString(),
      fim: fim.toISOString(),
      nota: a.nota?.trim() || undefined,
      autorId: eu.id,
      autorNome: eu.email,
      criadoEm: ts,
      atualizadoEm: ts,
    };
    await k.alterarRegistros(org.id, (regs) => regs.unshift(reg));
    return `Lançado: ${formatarDuracao(duracaoMs(reg))} em ${card?.titulo ?? "Sem projeto"} (${dataBr(a.data)} ${a.inicio}–${horaLocal(reg.fim)}).`;
  })
);

servidor.registerTool(
  "status_timer",
  {
    title: "Timer em andamento",
    description: "Mostra o meu timer em andamento (card, tempo, pausa e anotações), em qualquer aparelho.",
    inputSchema: { organizacao: zOrg },
    annotations: { readOnlyHint: true },
  },
  seguro(async ({ organizacao }: { organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(organizacao);
    const [t, b] = await Promise.all([k.lerMeuTimer(org.id), k.lerBoard(org.id)]);
    if (!t) return "Nenhum timer rodando.";
    const notas = (t.checkpoints ?? []).filter((c) => !c.pausaMs).map((c) => `${horaLocal(c.em)} ${c.texto}`);
    return [
      `Timer ${t.pausadoEm ? "PAUSADO" : "rodando"} em ${tituloDoCardId(b, t.cardId)} desde ${horaLocal(t.inicio)}: ${formatarDuracao(tempoTrabalhadoMs(t))} trabalhados.`,
      t.nota ? `Nota: ${t.nota}` : "",
      notas.length ? `Anotações: ${notas.join(" | ")}` : "",
    ].filter(Boolean).join("\n");
  })
);

servidor.registerTool(
  "iniciar_timer",
  {
    title: "Iniciar timer",
    description:
      "Inicia o meu timer num card (ou sem projeto, sem informar card). Se já houver um rodando, ele é parado e salvo antes. " +
      "O app aberto em qualquer aparelho passa a mostrar este timer.",
    inputSchema: {
      organizacao: zOrg,
      card: z.string().optional().describe("Id ou título do card; sem informar = sem projeto"),
      nota: z.string().optional().describe("O que vai ser feito"),
    },
  },
  seguro(async (a: { organizacao?: string; card?: string; nota?: string }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    const [b, eu, atual] = await Promise.all([k.lerBoard(org.id), k.eu(), k.lerMeuTimer(org.id)]);
    const card = a.card ? acharCard(b, a.card) : null;
    let antes = "";
    if (atual) {
      const reg = await k.pararMeuTimer(org.id, atual);
      antes = `Timer anterior (${tituloDoCardId(b, atual.cardId)}) parado${reg ? ` e salvo: ${formatarDuracao(duracaoMs(reg))}` : ""}.\n`;
    }
    const ts = agora();
    await k.gravarMeuTimer(org.id, {
      cardId: card?.id ?? "",
      inicio: ts,
      nota: a.nota?.trim() || undefined,
      autorId: eu.id,
      autorNome: eu.email,
      atualizadoEm: ts,
    });
    return `${antes}Timer iniciado em ${card?.titulo ?? "Sem projeto"} às ${horaLocal(ts)}.`;
  })
);

servidor.registerTool(
  "anotar_no_timer",
  {
    title: "Anotar no timer",
    description: "Marca um ponto na linha do tempo do timer em andamento (ex.: 'terminei a capa').",
    inputSchema: { texto: z.string().min(1), organizacao: zOrg },
  },
  seguro(async ({ texto: t, organizacao }: { texto: string; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(organizacao);
    const atual = await k.lerMeuTimer(org.id);
    if (!atual) throw new Error("Nenhum timer rodando para anotar.");
    const ts = agora();
    await k.gravarMeuTimer(org.id, {
      ...atual,
      checkpoints: [...(atual.checkpoints ?? []), { id: gerarId(), em: ts, texto: t.trim() }],
      atualizadoEm: ts,
    });
    return `Anotado às ${horaLocal(ts)}: ${t.trim()}`;
  })
);

servidor.registerTool(
  "parar_timer",
  {
    title: "Parar timer",
    description: "Para o meu timer em andamento e salva o registro de horas (fecha também uma pausa em aberto).",
    inputSchema: { organizacao: zOrg },
  },
  seguro(async ({ organizacao }: { organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(organizacao);
    const [atual, b] = await Promise.all([k.lerMeuTimer(org.id), k.lerBoard(org.id)]);
    if (!atual) return "Nenhum timer rodando.";
    const reg = await k.pararMeuTimer(org.id, atual);
    return reg
      ? `Timer parado: ${formatarDuracao(duracaoMs(reg))} em ${tituloDoCardId(b, atual.cardId)} (${horaLocal(reg.inicio)}–${horaLocal(reg.fim)}).`
      : "Timer parado (curto demais para virar registro).";
  })
);

await servidor.connect(new StdioServerTransport());
console.error(`[kando-mcp] pronto (perfil ${perfil})`);
