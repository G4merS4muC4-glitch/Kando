/**
 * Servidor MCP do Kando (stdio): o Claude (Claude Code) e o Hermes consultam e
 * alteram campanhas, cards, horas e o Mapa de Ideias do Kando, com o login do usuario.
 *
 *   node mcp/servidor.ts --perfil claude-code
 *
 * Antes, uma vez: node mcp/entrar.ts (login). Nada aqui escreve na saida padrao
 * fora do protocolo (ela e o canal do MCP); avisos vao para a saida de erro.
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type {
  Board,
  Campanha,
  CardConteudo,
  ComentarioIdeia,
  Ideia,
  IdeiasDoc,
  NotasIdeia,
  OrigemIdeia,
  PilarIdeia,
  Prioridade,
  ProjetoDados,
  RegistroTempo,
  StatusIdeia,
  TipoConteudo,
  TipoLigacao,
} from "../lib/types.ts";
import {
  CHAVES_NOTA,
  FORMATOS_IDEIA,
  MARCA_AMBAS,
  ORIGENS,
  PILARES,
  ROTULO_LIGACAO,
  ROTULO_PILAR,
  ROTULO_STATUS,
  STATUS_IDEIA,
  TIPOS_COMENTARIO,
  TIPOS_LIGACAO,
  cardDaIdeia,
  cardExistenteDaIdeia,
  campanhaPadraoDaIdeia,
  comentar,
  desligar,
  diasAteFimDaJanela,
  excluirIdeia,
  filtrarIdeias,
  ligacoesDaIdeia,
  ligar,
  limparJanela,
  mudarStatus,
  notaValida,
  novaIdeia,
  ordenarIdeias,
  pontuacao,
  registrarTema,
  sugerirCombinacoes,
  vetos,
  vincularCard,
  type AutorAcao,
} from "../lib/ideias.ts";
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
      "O Mapa de Ideias é o banco de ideias: a IA cria, avalia, critica e liga ideias; a pessoa aprova ou descarta no app; " +
      "a aprovada vira card com ideia_para_card. Antes de propor ideias, consulte vetos (temas descartados não se repropõem). " +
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

// ===== Mapa de Ideias =====
// Banco de ideias de conteudo: a IA mapeia, nota e critica; a pessoa aprova ou
// descarta no app. As regras (descartar com motivo, nao ressuscitar descartada,
// nao duplicar card) moram em lib/ideias.ts, as mesmas que a tela usa.

const STATUS_EDITAVEIS = ["nova", "em_analise", "aprovada", "descartada"] as const;
const zNota = z.number().int().min(1).max(5);
const zFontes = z.array(z.object({ titulo: z.string().optional(), url: z.string().min(1) }));
const zNotas = z
  .object({ forca: zNota.optional(), democratico: zNota.optional(), esforco: zNota.optional(), urgencia: zNota.optional() })
  .describe("Notas de 1 a 5. Em esforco, 5 = dá muito trabalho.");
const zIdeiaRef = z.string().describe("Id ou título da ideia");
const zDataOuVazio = z.union([zData, z.literal("")]);

const IA: AutorAcao = { nome: perfil === "hermes" ? "Hermes" : "Claude", ia: true };

function acharIdeia(doc: IdeiasDoc, ref: string): Ideia {
  const porId = doc.ideias.find((i) => i.id === ref);
  if (porId) return porId;
  const n = normalizar(ref);
  const exatas = doc.ideias.filter((i) => normalizar(i.titulo) === n);
  if (exatas.length === 1) return exatas[0];
  const parc = exatas.length > 1 ? exatas : doc.ideias.filter((i) => normalizar(i.titulo).includes(n));
  if (parc.length === 1) return parc[0];
  if (parc.length > 1) {
    throw new Error(
      `"${ref}" combina com ${parc.length} ideias. Use o id:\n` +
        parc.slice(0, 8).map((i) => `- ${i.titulo} (id: ${i.id})`).join("\n")
    );
  }
  throw new Error(`Ideia "${ref}" não encontrada. Use listar_ideias para achar o id.`);
}

/** Id da marca a partir do id ou do nome ("ambas" vale para as duas). */
function acharMarcaId(b: Board, ref: string): string {
  const n = normalizar(ref);
  if (n === "ambas" || n === "as duas") return MARCA_AMBAS;
  const marcas = [
    ...(b.marcas ?? []).map((m) => ({ id: m.id, nome: m.nome })),
    ...Object.entries(MARCAS_FIXAS).map(([id, nome]) => ({ id, nome })),
  ];
  const achada = marcas.find((m) => m.id === ref) ?? marcas.find((m) => normalizar(m.nome) === n) ?? marcas.find((m) => normalizar(m.nome).includes(n));
  if (!achada) throw new Error(`Marca "${ref}" não encontrada. Marcas: ${[...new Set(marcas.map((m) => m.nome))].join(", ")} (ou "ambas").`);
  return achada.id;
}

const nomeMarcaIdeia = (b: Board, id: string) => (id === MARCA_AMBAS ? "Ambas" : id ? nomeMarca(b, id) : "Sem marca");
const estrelas = (i: Ideia) => `força ${i.notas.forca} · democrático ${i.notas.democratico} · esforço ${i.notas.esforco} · urgência ${i.notas.urgencia}`;

function textoJanela(i: Ideia): string {
  if (!i.janela?.de && !i.janela?.ate) return "";
  const dias = diasAteFimDaJanela(i);
  const resta = dias === null ? "" : dias < 0 ? " (JÁ PASSOU)" : dias === 0 ? " (acaba hoje)" : ` (faltam ${dias} dia${dias === 1 ? "" : "s"})`;
  return `janela ${i.janela.de ? dataBr(i.janela.de) : "…"} a ${i.janela.ate ? dataBr(i.janela.ate) : "…"}${resta}`;
}

function linhaIdeia(b: Board, i: Ideia): string {
  const partes = [
    `[${ROTULO_STATUS[i.status]}] ${i.titulo || "Sem título"}`,
    nomeMarcaIdeia(b, i.marca),
    i.formatos.map((f) => ROTULO_TIPO[f] ?? f).join("/"),
    i.tema ? `tema ${i.tema}` : "",
    i.pilar ? ROTULO_PILAR[i.pilar] : "",
    `força ${i.notas.forca} · urgência ${i.notas.urgencia}`,
    textoJanela(i),
  ].filter(Boolean);
  return `- ${partes.join(" · ")} · id: ${i.id}`;
}

async function contextoIdeias(organizacao?: string) {
  const k = kando();
  const org = await k.organizacao(organizacao);
  const [b, doc] = await Promise.all([k.lerBoard(org.id), k.lerIdeias(org.id)]);
  return { k, org, b, doc };
}

servidor.registerTool(
  "listar_ideias",
  {
    title: "Listar ideias",
    description:
      "Lista as ideias do Mapa de Ideias (banco de ideias de conteúdo), na ordem padrão: urgência (janela perto do fim) e depois força. " +
      "Sem informar status, mostra todas menos as descartadas (para essas use vetos).",
    inputSchema: {
      organizacao: zOrg,
      marca: z.string().optional().describe('Nome ou id da marca, ou "ambas"'),
      status: z.enum(STATUS_IDEIA).optional(),
      tema: z.string().optional(),
      pilar: z.enum(PILARES).optional(),
      busca: z.string().optional().describe("Texto no título, resumo ou tema"),
      notaMinima: zNota.optional().describe("Nota de força mínima"),
      limite: z.number().int().min(1).max(200).optional().describe("Máximo de ideias (padrão 50)"),
    },
    annotations: { readOnlyHint: true },
  },
  seguro(async (a: {
    organizacao?: string; marca?: string; status?: StatusIdeia; tema?: string; pilar?: PilarIdeia;
    busca?: string; notaMinima?: number; limite?: number;
  }) => {
    const { b, doc, k } = await contextoIdeias(a.organizacao);
    const base = a.status ? doc.ideias : doc.ideias.filter((i) => i.status !== "descartada");
    const lista = ordenarIdeias(
      filtrarIdeias(base, {
        marca: a.marca ? acharMarcaId(b, a.marca) : undefined,
        status: a.status,
        tema: a.tema,
        pilar: a.pilar,
        busca: a.busca,
        notaMinima: a.notaMinima,
      })
    );
    if (lista.length === 0) return "Nenhuma ideia com esses filtros.";
    const limite = a.limite ?? 50;
    return [
      `${lista.length} ideia(s)${lista.length > limite ? `, mostrando ${limite}` : ""}:`,
      ...lista.slice(0, limite).map((i) => linhaIdeia(b, i)),
      `Abrir: ${k.link("/ideias")}`,
    ].join("\n");
  })
);

servidor.registerTool(
  "ver_ideia",
  {
    title: "Ver ideia",
    description: "Mostra tudo de uma ideia: resumo, notas, teste do seguidor, fontes, janela, comentários, ligações e o card (se virou card).",
    inputSchema: { ideia: zIdeiaRef, organizacao: zOrg },
    annotations: { readOnlyHint: true },
  },
  seguro(async ({ ideia, organizacao }: { ideia: string; organizacao?: string }) => {
    const { b, doc, k } = await contextoIdeias(organizacao);
    const i = acharIdeia(doc, ideia);
    const card = cardExistenteDaIdeia(b, i);
    const ligs = ligacoesDaIdeia(doc, i.id).map((l) => {
      const outra = doc.ideias.find((x) => x.id === (l.de === i.id ? l.para : l.de));
      const sentido = l.de === i.id ? ROTULO_LIGACAO[l.tipo] : `${ROTULO_LIGACAO[l.tipo]} (vinda de)`;
      return `- ${sentido}: ${outra?.titulo ?? "?"}${l.nota ? ` · "${l.nota}"` : ""} · id: ${outra?.id}`;
    });
    const coment = i.comentarios.map(
      (c) => `- ${dataBr(diaLocal(c.em))} ${horaLocal(c.em)} · ${c.autor}${c.ia ? " (IA)" : ""} · ${c.tipo}: ${c.texto}`
    );
    return [
      `# ${i.titulo || "Sem título"}`,
      linhaIdeia(b, i),
      `Notas: ${estrelas(i)}${i.origem ? ` · Origem: ${i.origem}` : ""} · Criada por ${i.criadoPor} em ${dataBr(diaLocal(i.criadoEm))}`,
      i.motivoDescarte ? `Motivo do descarte: ${i.motivoDescarte}` : "",
      card ? `Card: ${card.titulo} · ${etapasDe(b).find((e) => e.id === card.etapa)?.titulo ?? card.etapa} · id: ${card.id}` : "",
      i.resumo ? `\n## Resumo\n${i.resumo}` : "",
      i.testeSeguidor ? `\n## Teste do seguidor\n${i.testeSeguidor}` : "",
      i.fontes.length ? `\n## Fontes\n${i.fontes.map((f) => `- ${f.titulo}: ${f.url}`).join("\n")}` : "",
      i.referenciaUrl ? `\nReferência: ${i.referenciaUrl}` : "",
      ligs.length ? `\n## Ligações\n${ligs.join("\n")}` : "",
      coment.length ? `\n## Comentários\n${coment.join("\n")}` : "",
      `\nAbrir: ${k.link(`/ideias?ideia=${i.id}`)}`,
    ].filter(Boolean).join("\n");
  })
);

const zCamposIdeia = {
  marca: z.string().optional().describe('Nome ou id da marca, ou "ambas"'),
  formatos: z.array(z.enum(FORMATOS_IDEIA)).optional().describe("Formatos possíveis; o primeiro vira o tipo do card"),
  tema: z.string().optional().describe('Ex.: "WhatsApp", "Backup", "IA", "Datas"'),
  pilar: z.enum(PILARES).optional(),
  resumo: z.string().optional().describe("2 a 4 linhas: o que é e o que o seguidor ganha"),
  fontes: zFontes.optional(),
  notas: zNotas.optional(),
  testeSeguidor: z.string().optional().describe('"O dono ganha algo concreto?" em 1 frase'),
  janelaDe: zData.optional().describe("Início da janela em que a ideia faz sentido"),
  janelaAte: zData.optional().describe("Fim da janela"),
  origem: z.enum(ORIGENS).optional().describe("Padrão: ia"),
  referenciaUrl: z.string().optional().describe("Post do concorrente que inspirou"),
};

type CamposIdeia = {
  marca?: string; formatos?: TipoConteudo[]; tema?: string; pilar?: PilarIdeia | ""; resumo?: string;
  fontes?: { titulo?: string; url: string }[]; notas?: Partial<Record<keyof NotasIdeia, number>>; testeSeguidor?: string;
  janelaDe?: string; janelaAte?: string; origem?: OrigemIdeia | ""; referenciaUrl?: string;
};

const fontesLimpas = (f?: { titulo?: string; url: string }[]) =>
  (f ?? []).filter((x) => x.url.trim()).map((x) => ({ titulo: x.titulo?.trim() || x.url.trim(), url: x.url.trim() }));

servidor.registerTool(
  "criar_ideias",
  {
    title: "Criar ideias",
    description:
      "Cria uma ou várias ideias (status Nova) no Mapa de Ideias. Antes de propor, consulte vetos: título igual ao de uma ideia descartada é recusado, " +
      "e título igual ao de uma ideia que já existe é pulado. O título é o gancho, como sairia na capa.",
    inputSchema: {
      organizacao: zOrg,
      ideias: z.array(z.object({ titulo: z.string().min(1), ...zCamposIdeia })).min(1).max(40),
    },
  },
  seguro(async (a: { organizacao?: string; ideias: ({ titulo: string } & CamposIdeia)[] }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    const b = await k.lerBoard(org.id);
    // Resolve as marcas antes de gravar: nome errado falha sem criar nada pela metade.
    const prontas = a.ideias.map((d) => ({ d, marca: d.marca ? acharMarcaId(b, d.marca) : "" }));
    const r = await k.alterarIdeias(org.id, (doc) => {
      const criadas: Ideia[] = [];
      const puladas: string[] = [];
      for (const { d, marca } of prontas) {
        const n = normalizar(d.titulo);
        const igual = doc.ideias.find((i) => normalizar(i.titulo) === n);
        if (igual) {
          puladas.push(
            igual.status === "descartada"
              ? `- "${d.titulo}": VETADA (descartada: ${igual.motivoDescarte ?? "sem motivo"})`
              : `- "${d.titulo}": já existe (${ROTULO_STATUS[igual.status]}, id: ${igual.id})`
          );
          continue;
        }
        const nova = novaIdeia(
          {
            titulo: d.titulo,
            marca,
            formatos: d.formatos,
            tema: d.tema,
            pilar: d.pilar || undefined,
            resumo: d.resumo,
            fontes: fontesLimpas(d.fontes),
            notas: d.notas,
            testeSeguidor: d.testeSeguidor,
            janela: { de: d.janelaDe, ate: d.janelaAte },
            origem: d.origem || "ia",
            referenciaUrl: d.referenciaUrl,
          },
          IA.nome
        );
        registrarTema(doc, nova.tema);
        doc.ideias.unshift(nova);
        criadas.push(nova);
      }
      return { criadas, puladas };
    });
    return [
      `${r.criadas.length} ideia(s) criada(s):`,
      ...r.criadas.map((i) => linhaIdeia(b, i)),
      r.puladas.length ? `\nNão criadas (${r.puladas.length}):\n${r.puladas.join("\n")}` : "",
      `Abrir: ${k.link("/ideias")}`,
    ].filter(Boolean).join("\n");
  })
);

servidor.registerTool(
  "editar_ideia",
  {
    title: "Editar ideia",
    description:
      'Altera campos de uma ideia (só os informados). Texto vazio ("") limpa um campo opcional (tema, pilar, testeSeguidor, janelaDe, janelaAte, origem, referenciaUrl). ' +
      "fontes substitui a lista inteira; notas aceita só as que mudam. Para mudar o status use mudar_status_ideia.",
    inputSchema: {
      ideia: zIdeiaRef,
      organizacao: zOrg,
      titulo: z.string().min(1).optional(),
      ...zCamposIdeia,
      pilar: z.enum([...PILARES, ""]).optional(),
      origem: z.enum([...ORIGENS, ""]).optional(),
      janelaDe: zDataOuVazio.optional(),
      janelaAte: zDataOuVazio.optional(),
      posicaoX: z.number().optional().describe("Posição no mapa visual"),
      posicaoY: z.number().optional(),
    },
  },
  seguro(async (a: { ideia: string; organizacao?: string; titulo?: string; posicaoX?: number; posicaoY?: number } & CamposIdeia) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    const b = await k.lerBoard(org.id);
    const marca = a.marca !== undefined ? (a.marca ? acharMarcaId(b, a.marca) : "") : undefined;
    const { ideia, mudou } = await k.alterarIdeias(org.id, (doc) => {
      const i = acharIdeia(doc, a.ideia);
      const mudou: string[] = [];
      if (a.titulo !== undefined) { i.titulo = a.titulo.trim(); mudou.push("titulo"); }
      if (marca !== undefined) { i.marca = marca; mudou.push("marca"); }
      if (a.formatos) { i.formatos = a.formatos; mudou.push("formatos"); }
      if (a.resumo !== undefined) { i.resumo = a.resumo.trim(); mudou.push("resumo"); }
      if (a.fontes) { i.fontes = fontesLimpas(a.fontes); mudou.push("fontes"); }
      if (a.notas) {
        for (const chave of CHAVES_NOTA) if (a.notas[chave] !== undefined) i.notas[chave] = notaValida(a.notas[chave]);
        mudou.push("notas");
      }
      // Opcionais: "" limpa.
      if (a.tema !== undefined) { if (a.tema.trim()) { i.tema = a.tema.trim(); registrarTema(doc, i.tema); } else delete i.tema; mudou.push("tema"); }
      if (a.pilar !== undefined) { if (a.pilar) i.pilar = a.pilar; else delete i.pilar; mudou.push("pilar"); }
      if (a.origem !== undefined) { if (a.origem) i.origem = a.origem; else delete i.origem; mudou.push("origem"); }
      if (a.testeSeguidor !== undefined) { if (a.testeSeguidor.trim()) i.testeSeguidor = a.testeSeguidor.trim(); else delete i.testeSeguidor; mudou.push("testeSeguidor"); }
      if (a.referenciaUrl !== undefined) { if (a.referenciaUrl.trim()) i.referenciaUrl = a.referenciaUrl.trim(); else delete i.referenciaUrl; mudou.push("referenciaUrl"); }
      if (a.janelaDe !== undefined || a.janelaAte !== undefined) {
        const janela = limparJanela({
          de: a.janelaDe !== undefined ? a.janelaDe : i.janela?.de,
          ate: a.janelaAte !== undefined ? a.janelaAte : i.janela?.ate,
        });
        if (janela) i.janela = janela; else delete i.janela;
        mudou.push("janela");
      }
      if (a.posicaoX !== undefined || a.posicaoY !== undefined) {
        i.posicao = { x: a.posicaoX ?? i.posicao?.x ?? 0, y: a.posicaoY ?? i.posicao?.y ?? 0 };
        mudou.push("posicao");
      }
      if (mudou.length === 0) throw new Error("Nenhum campo para alterar foi informado.");
      i.atualizadoEm = agora();
      return { ideia: i, mudou };
    });
    return `Ideia atualizada (${mudou.join(", ")}):\n${linhaIdeia(b, ideia)}`;
  })
);

servidor.registerTool(
  "mudar_status_ideia",
  {
    title: "Mudar status da ideia",
    description:
      "Muda o status de uma ideia: nova, em_analise, aprovada ou descartada. Descartar exige motivo (vira veto). " +
      "Ideia descartada não volta pela IA: só uma pessoa move no app. Para virar card use ideia_para_card.",
    inputSchema: {
      ideia: zIdeiaRef,
      status: z.enum(STATUS_EDITAVEIS),
      motivo: z.string().optional().describe("Obrigatório ao descartar; opcional nos outros (fica na linha do tempo)"),
      organizacao: zOrg,
    },
  },
  seguro(async (a: { ideia: string; status: (typeof STATUS_EDITAVEIS)[number]; motivo?: string; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    return k.alterarIdeias(org.id, (doc) => {
      const i = acharIdeia(doc, a.ideia);
      const de = i.status;
      if (!mudarStatus(i, a.status, IA, { motivo: a.motivo })) return `"${i.titulo}" já está em ${ROTULO_STATUS[a.status]}.`;
      return `"${i.titulo}": ${ROTULO_STATUS[de]} → ${ROTULO_STATUS[a.status]}${a.status === "descartada" ? ` (motivo: ${i.motivoDescarte})` : ""}.`;
    });
  })
);

servidor.registerTool(
  "comentar_ideia",
  {
    title: "Comentar ideia",
    description: "Acrescenta um comentário na linha do tempo da ideia (nota, crítica, sugestão ou decisão), marcado como vindo da IA. O histórico nunca é apagado.",
    inputSchema: {
      ideia: zIdeiaRef,
      texto: z.string().min(1),
      tipo: z.enum(TIPOS_COMENTARIO).optional().describe("Padrão: nota"),
      organizacao: zOrg,
    },
  },
  seguro(async (a: { ideia: string; texto: string; tipo?: ComentarioIdeia["tipo"]; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    return k.alterarIdeias(org.id, (doc) => {
      const i = acharIdeia(doc, a.ideia);
      comentar(i, a.texto, a.tipo ?? "nota", IA);
      return `Comentário (${a.tipo ?? "nota"}) registrado em "${i.titulo}". Total: ${i.comentarios.length}.`;
    });
  })
);

servidor.registerTool(
  "avaliar_ideia",
  {
    title: "Avaliar ideia",
    description:
      "Dá as 4 notas (força, democrático, esforço, urgência; 1 a 5), o teste do seguidor em 1 frase e um comentário com a justificativa. " +
      "Ideia Nova passa para Em análise.",
    inputSchema: {
      ideia: zIdeiaRef,
      forca: zNota.describe("O quanto o gancho prende"),
      democratico: zNota.describe("Serve para qualquer dono de negócio"),
      esforco: zNota.describe("5 = dá muito trabalho para produzir"),
      urgencia: zNota.describe("5 = precisa sair logo"),
      testeSeguidor: z.string().optional().describe('"O dono ganha algo concreto?" em 1 frase'),
      justificativa: z.string().min(1).describe("Por que essas notas (vira comentário de crítica)"),
      organizacao: zOrg,
    },
  },
  seguro(async (a: {
    ideia: string; forca: number; democratico: number; esforco: number; urgencia: number;
    testeSeguidor?: string; justificativa: string; organizacao?: string;
  }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    return k.alterarIdeias(org.id, (doc) => {
      const i = acharIdeia(doc, a.ideia);
      i.notas = { forca: notaValida(a.forca), democratico: notaValida(a.democratico), esforco: notaValida(a.esforco), urgencia: notaValida(a.urgencia) };
      if (a.testeSeguidor?.trim()) i.testeSeguidor = a.testeSeguidor.trim();
      comentar(i, `Avaliação (${estrelas(i)}): ${a.justificativa.trim()}`, "critica", IA);
      if (i.status === "nova") mudarStatus(i, "em_analise", IA);
      i.atualizadoEm = agora();
      return `"${i.titulo}" avaliada: ${estrelas(i)} · pontuação ${pontuacao(i)}/5 · status ${ROTULO_STATUS[i.status]}.`;
    });
  })
);

servidor.registerTool(
  "ligar_ideias",
  {
    title: "Ligar ideias",
    description:
      "Liga duas ideias no mapa: combina (viram uma peça só), sequencia (a primeira vem antes), substitui (a primeira toma o lugar da segunda) " +
      "ou duplicada (a primeira repete a segunda). Se já estavam ligadas, atualiza o tipo e a nota.",
    inputSchema: {
      de: zIdeiaRef,
      para: zIdeiaRef,
      tipo: z.enum(TIPOS_LIGACAO).optional().describe("Padrão: combina"),
      nota: z.string().optional().describe("Por que se ligam"),
      organizacao: zOrg,
    },
  },
  seguro(async (a: { de: string; para: string; tipo?: TipoLigacao; nota?: string; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    return k.alterarIdeias(org.id, (doc) => {
      const de = acharIdeia(doc, a.de);
      const para = acharIdeia(doc, a.para);
      const l = ligar(doc, de.id, para.id, a.tipo ?? "combina", a.nota);
      return `Ligadas: "${de.titulo}" ${ROTULO_LIGACAO[l.tipo].toLowerCase()} "${para.titulo}"${l.nota ? ` · "${l.nota}"` : ""}.`;
    });
  })
);

servidor.registerTool(
  "desligar_ideias",
  {
    title: "Desligar ideias",
    description: "Remove a ligação entre duas ideias.",
    inputSchema: { de: zIdeiaRef, para: zIdeiaRef, organizacao: zOrg },
  },
  seguro(async (a: { de: string; para: string; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    return k.alterarIdeias(org.id, (doc) => {
      const de = acharIdeia(doc, a.de);
      const para = acharIdeia(doc, a.para);
      return desligar(doc, de.id, para.id)
        ? `Ligação removida entre "${de.titulo}" e "${para.titulo}".`
        : `"${de.titulo}" e "${para.titulo}" não estavam ligadas.`;
    });
  })
);

servidor.registerTool(
  "sugerir_combinacoes",
  {
    title: "Sugerir combinações de ideias",
    description:
      "Devolve pares de ideias com o mesmo tema ou pilar que ainda não estão ligados (descartadas ficam de fora), para analisar se viram uma peça só. " +
      "Depois de analisar, use ligar_ideias nos pares que fazem sentido.",
    inputSchema: {
      organizacao: zOrg,
      marca: z.string().optional().describe('Só pares desta marca (nome ou id)'),
      limite: z.number().int().min(1).max(60).optional().describe("Máximo de pares (padrão 20)"),
    },
    annotations: { readOnlyHint: true },
  },
  seguro(async (a: { organizacao?: string; marca?: string; limite?: number }) => {
    const { b, doc } = await contextoIdeias(a.organizacao);
    const pares = sugerirCombinacoes(doc, a.limite ?? 20, a.marca ? { marca: acharMarcaId(b, a.marca) } : undefined);
    if (pares.length === 0) return "Nenhum par com o mesmo tema ou pilar ainda sem ligação.";
    return [
      `${pares.length} par(es) para analisar:`,
      ...pares.map(
        (p, n) =>
          `${n + 1}. ${p.motivo}\n   A: ${p.a.titulo} (${ROTULO_STATUS[p.a.status]}, id: ${p.a.id})\n      ${p.a.resumo.slice(0, 160)}` +
          `\n   B: ${p.b.titulo} (${ROTULO_STATUS[p.b.status]}, id: ${p.b.id})\n      ${p.b.resumo.slice(0, 160)}`
      ),
    ].join("\n");
  })
);

servidor.registerTool(
  "ideia_para_card",
  {
    title: "Transformar ideia em card",
    description:
      "Cria o card de conteúdo a partir da ideia e vincula os dois: copia título, tipo (o primeiro formato), briefing (resumo, teste do seguidor e fontes) e a data sugerida pela janela. " +
      "A ideia fica como Virou card. Se a ideia já virou card, devolve o card que existe (não duplica). " +
      "Sem campanha, usa a campanha geral da marca; sem etapa, a inicial (Ideias).",
    inputSchema: {
      ideia: zIdeiaRef,
      campanha: z.string().optional().describe("Nome ou id da campanha (padrão: a geral da marca da ideia)"),
      etapa: z.string().optional().describe("Nome ou id da etapa (padrão: a inicial, ex.: Ideias; outra opção comum: Briefing)"),
      tipo: z.enum(TIPOS).optional().describe("Tipo do card (padrão: o primeiro formato da ideia)"),
      organizacao: zOrg,
    },
  },
  seguro(async (a: { ideia: string; campanha?: string; etapa?: string; tipo?: TipoConteudo; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(a.organizacao);
    const ideia = acharIdeia(await k.lerIdeias(org.id), a.ideia);
    if (ideia.status === "descartada") {
      throw new Error(`"${ideia.titulo}" foi descartada (${ideia.motivoDescarte ?? "sem motivo"}). Ideia descartada só volta se uma pessoa mover no app.`);
    }
    // 1) O card: se ja existe (por qualquer um dos dois vinculos), reaproveita.
    const r = await k.alterarBoard(org.id, (b) => {
      const existente = cardExistenteDaIdeia(b, ideia);
      if (existente) return { card: existente, board: b, novo: false };
      const camp = a.campanha ? acharCampanha(b, a.campanha) : campanhaPadraoDaIdeia(b, ideia);
      if (!camp) throw new Error("Não há campanha ativa para receber o card. Crie uma campanha no app ou informe a campanha.");
      const card = cardDaIdeia(ideia, { campanhaId: camp.id, etapa: a.etapa ? acharEtapa(b, a.etapa).id : inicialIdDe(b), tipo: a.tipo });
      b.cards = [card, ...b.cards];
      return { card, board: b, novo: true };
    });
    // 2) O vinculo na ideia (e o status Virou card).
    await k.alterarIdeias(org.id, (doc) => {
      const i = doc.ideias.find((x) => x.id === ideia.id);
      if (i) vincularCard(i, r.card.id, IA);
    });
    return [
      r.novo ? `Card criado a partir de "${ideia.titulo}":` : `"${ideia.titulo}" já tinha virado card (nada foi duplicado):`,
      linhaCard(r.board, r.card, true),
      `Abrir: ${k.link(`/campanha/${r.card.campanhaId}`)}`,
    ].join("\n");
  })
);

servidor.registerTool(
  "excluir_ideia",
  {
    title: "Excluir ideia",
    description: "Apaga uma ideia, só se o status for Nova (ex.: criada por engano). As demais não se apagam: descarte com mudar_status_ideia, para o histórico ficar.",
    inputSchema: { ideia: zIdeiaRef, organizacao: zOrg },
    annotations: { destructiveHint: true },
  },
  seguro(async ({ ideia, organizacao }: { ideia: string; organizacao?: string }) => {
    const k = kando();
    const org = await k.organizacao(organizacao);
    return k.alterarIdeias(org.id, (doc) => {
      const i = excluirIdeia(doc, acharIdeia(doc, ideia).id);
      return `Ideia "${i.titulo}" excluída.`;
    });
  })
);

servidor.registerTool(
  "vetos",
  {
    title: "Vetos (ideias descartadas)",
    description: "Lista os títulos e os motivos das ideias descartadas. Consulte antes de propor ideias: tema vetado não deve ser reproposto.",
    inputSchema: { organizacao: zOrg, marca: z.string().optional().describe("Nome ou id da marca") },
    annotations: { readOnlyHint: true },
  },
  seguro(async ({ organizacao, marca }: { organizacao?: string; marca?: string }) => {
    const { b, doc } = await contextoIdeias(organizacao);
    const lista = filtrarIdeias(vetos(doc), { marca: marca ? acharMarcaId(b, marca) : undefined });
    if (lista.length === 0) return "Nenhuma ideia descartada: não há vetos.";
    return [
      `${lista.length} veto(s). Não reproponha estes temas:`,
      ...lista.map((i) => `- ${i.titulo} · ${nomeMarcaIdeia(b, i.marca)}${i.tema ? ` · tema ${i.tema}` : ""} · motivo: ${i.motivoDescarte ?? "sem motivo"}`),
    ].join("\n");
  })
);

await servidor.connect(new StdioServerTransport());
console.error(`[kando-mcp] pronto (perfil ${perfil})`);
