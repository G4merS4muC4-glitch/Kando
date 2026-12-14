/**
 * Regras do Mapa de Ideias (banco de ideias de conteudo), sem interface.
 *
 * Este arquivo e usado pelo app E pelo servidor MCP (mcp/servidor.ts), para a
 * IA e a tela seguirem exatamente as mesmas regras. Por isso ele nao importa
 * nada alem de tipos: precisa rodar direto no Node, sem o Next.
 *
 * Regras que moram aqui:
 * - descartar exige motivo (vira veto para a IA nao repropor o tema);
 * - descartada nunca volta sozinha: so o humano tira de la;
 * - virar card nao duplica (a ideia guarda o cardId; o card guarda o ideiaId);
 * - comentario so acrescenta (o historico nao e apagado);
 * - ordem padrao: urgencia (janela perto do fim), depois forca.
 */

import type {
  Board,
  Campanha,
  CardConteudo,
  ComentarioIdeia,
  Ideia,
  IdeiasDoc,
  Ligacao,
  NotaIdeia,
  NotasIdeia,
  OrigemIdeia,
  PilarIdeia,
  StatusIdeia,
  TipoConteudo,
  TipoLigacao,
} from "./types";

// ----- Vocabulario -----

/** Colunas do quadro de ideias, na ordem (Descartada fica recolhida no fim). */
export const STATUS_IDEIA: StatusIdeia[] = ["nova", "em_analise", "aprovada", "virou_card", "descartada"];

export const ROTULO_STATUS: Record<StatusIdeia, string> = {
  nova: "Nova",
  em_analise: "Em análise",
  aprovada: "Aprovada",
  virou_card: "Virou card",
  descartada: "Descartada",
};

export const COR_STATUS: Record<StatusIdeia, string> = {
  nova: "#044B8C",
  em_analise: "#E0A400",
  aprovada: "#16A34A",
  virou_card: "#002952",
  descartada: "#8790AB",
};

export const PILARES: PilarIdeia[] = ["utilitario", "bastidor", "noticia", "data", "produto", "humor"];

export const ROTULO_PILAR: Record<PilarIdeia, string> = {
  utilitario: "Utilitário",
  bastidor: "Bastidor",
  noticia: "Notícia",
  data: "Data",
  produto: "Produto",
  humor: "Humor",
};

export const TIPOS_LIGACAO: TipoLigacao[] = ["combina", "sequencia", "substitui", "duplicada"];

export const ROTULO_LIGACAO: Record<TipoLigacao, string> = {
  combina: "Combina com",
  sequencia: "Sequência de",
  substitui: "Substitui",
  duplicada: "Duplicada de",
};

export const ORIGENS: OrigemIdeia[] = ["ia", "samuel", "concorrente", "noticia", "sugestao"];

export const ROTULO_ORIGEM: Record<OrigemIdeia, string> = {
  ia: "IA",
  samuel: "Samuel",
  concorrente: "Concorrente",
  noticia: "Notícia",
  sugestao: "Sugestão",
};

/** Formatos que uma ideia pode ter (projeto e servico nao sao formato de post). */
export const FORMATOS_IDEIA: TipoConteudo[] = ["reels", "carrossel", "post", "stories", "materialRico", "ebook"];

export const ROTULO_FORMATO: Record<string, string> = {
  reels: "Reels",
  carrossel: "Carrossel",
  post: "Post",
  stories: "Stories",
  materialRico: "Material Rico",
  ebook: "E-book",
  projeto: "Projeto",
  servico: "Serviço",
};

export const CHAVES_NOTA: (keyof NotasIdeia)[] = ["forca", "democratico", "esforco", "urgencia"];

export const ROTULO_NOTA: Record<keyof NotasIdeia, string> = {
  forca: "Força",
  democratico: "Democrático",
  esforco: "Esforço",
  urgencia: "Urgência",
};

export const DICA_NOTA: Record<keyof NotasIdeia, string> = {
  forca: "O quanto o gancho prende",
  democratico: "Serve para qualquer dono de negócio",
  esforco: "5 = dá muito trabalho para produzir",
  urgencia: "5 = precisa sair logo",
};

export const TIPOS_COMENTARIO: ComentarioIdeia["tipo"][] = ["nota", "critica", "sugestao", "decisao"];

export const ROTULO_COMENTARIO: Record<ComentarioIdeia["tipo"], string> = {
  nota: "Nota",
  critica: "Crítica",
  sugestao: "Sugestão",
  decisao: "Decisão",
};

export const NOTAS_PADRAO: NotasIdeia = { forca: 3, democratico: 3, esforco: 3, urgencia: 3 };

export const MARCA_AMBAS = "ambas";

// ----- Utilidades -----

const agoraISO = () => new Date().toISOString();

function novoId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `id_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

/** Hoje em yyyy-mm-dd (horario local), para comparar com a janela da ideia. */
export function hojeLocal(): string {
  const d = new Date();
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}

/** Texto sem acento e em minusculas (busca e comparacao de tema). */
export function semAcento(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

/** Garante uma nota valida (inteiro de 1 a 5). */
export function notaValida(n: unknown, padrao: NotaIdeia = 3): NotaIdeia {
  const v = Math.round(Number(n));
  return v >= 1 && v <= 5 ? (v as NotaIdeia) : padrao;
}

// ----- Documento -----

export function docVazio(): IdeiasDoc {
  return { ideias: [], ligacoes: [], temas: [] };
}

/** Garante a forma minima do documento e de cada ideia (linha vazia ou dado antigo). */
export function normalizarIdeiasDoc(bruto: unknown): IdeiasDoc {
  const d = (bruto ?? {}) as Partial<IdeiasDoc>;
  const ideias = (Array.isArray(d.ideias) ? d.ideias : [])
    .filter((i) => i && typeof i.id === "string")
    .map((i) => ({
      ...i,
      titulo: i.titulo ?? "",
      marca: i.marca ?? "",
      formatos: Array.isArray(i.formatos) ? i.formatos : [],
      status: STATUS_IDEIA.includes(i.status) ? i.status : "nova",
      resumo: i.resumo ?? "",
      fontes: Array.isArray(i.fontes) ? i.fontes : [],
      notas: {
        forca: notaValida(i.notas?.forca),
        democratico: notaValida(i.notas?.democratico),
        esforco: notaValida(i.notas?.esforco),
        urgencia: notaValida(i.notas?.urgencia),
      },
      comentarios: Array.isArray(i.comentarios) ? i.comentarios : [],
    }));
  const ids = new Set(ideias.map((i) => i.id));
  return {
    ideias,
    // Ligacao que aponta para ideia que nao existe mais nao serve para nada.
    ligacoes: (Array.isArray(d.ligacoes) ? d.ligacoes : []).filter((l) => l && ids.has(l.de) && ids.has(l.para)),
    temas: Array.isArray(d.temas) ? d.temas.filter((t) => typeof t === "string" && t.trim()) : [],
  };
}

/** Guarda o tema na lista de temas do documento (sem repetir, ignorando acento e caixa). */
export function registrarTema(doc: IdeiasDoc, tema?: string): void {
  const t = tema?.trim();
  if (!t) return;
  if (!doc.temas.some((x) => semAcento(x) === semAcento(t))) doc.temas.push(t);
}

/** Todos os temas conhecidos: os cadastrados e os que ja estao em alguma ideia. */
export function temasDe(doc: IdeiasDoc): string[] {
  const mapa = new Map<string, string>();
  [...doc.temas, ...doc.ideias.map((i) => i.tema ?? "")].forEach((t) => {
    const limpo = t.trim();
    if (limpo && !mapa.has(semAcento(limpo))) mapa.set(semAcento(limpo), limpo);
  });
  return [...mapa.values()].sort((a, b) => a.localeCompare(b, "pt-BR"));
}

export interface DadosNovaIdeia {
  titulo: string;
  marca?: string;
  formatos?: TipoConteudo[];
  tema?: string;
  pilar?: PilarIdeia;
  resumo?: string;
  fontes?: { titulo: string; url: string }[];
  notas?: Partial<Record<keyof NotasIdeia, number>>;
  testeSeguidor?: string;
  janela?: { de?: string; ate?: string };
  origem?: OrigemIdeia;
  referenciaUrl?: string;
  posicao?: { x: number; y: number };
}

/** Monta uma ideia nova (status "nova") com os padroes. Nao grava: quem chama poe no documento. */
export function novaIdeia(dados: DadosNovaIdeia, autor: string): Ideia {
  const ts = agoraISO();
  const janela = limparJanela(dados.janela);
  return {
    id: novoId(),
    titulo: dados.titulo.trim(),
    marca: dados.marca?.trim() || "",
    formatos: dados.formatos ?? [],
    ...(dados.tema?.trim() ? { tema: dados.tema.trim() } : {}),
    ...(dados.pilar ? { pilar: dados.pilar } : {}),
    status: "nova",
    resumo: dados.resumo?.trim() ?? "",
    fontes: (dados.fontes ?? []).filter((f) => f.url?.trim()).map((f) => ({ titulo: f.titulo?.trim() || f.url.trim(), url: f.url.trim() })),
    notas: {
      forca: notaValida(dados.notas?.forca),
      democratico: notaValida(dados.notas?.democratico),
      esforco: notaValida(dados.notas?.esforco),
      urgencia: notaValida(dados.notas?.urgencia),
    },
    ...(dados.testeSeguidor?.trim() ? { testeSeguidor: dados.testeSeguidor.trim() } : {}),
    comentarios: [],
    ...(janela ? { janela } : {}),
    ...(dados.origem ? { origem: dados.origem } : {}),
    ...(dados.referenciaUrl?.trim() ? { referenciaUrl: dados.referenciaUrl.trim() } : {}),
    ...(dados.posicao ? { posicao: dados.posicao } : {}),
    criadoPor: autor,
    criadoEm: ts,
    atualizadoEm: ts,
  };
}

/** Janela sem datas vira "sem janela"; datas invertidas sao postas em ordem. */
export function limparJanela(j?: { de?: string; ate?: string }): { de?: string; ate?: string } | undefined {
  let de = j?.de?.trim() || undefined;
  let ate = j?.ate?.trim() || undefined;
  if (!de && !ate) return undefined;
  if (de && ate && de > ate) [de, ate] = [ate, de];
  return { ...(de ? { de } : {}), ...(ate ? { ate } : {}) };
}

// ----- Ordem e filtros -----

/** Dias ate o fim da janela (negativo = ja passou). Sem fim definido = null. */
export function diasAteFimDaJanela(ideia: Ideia, hoje = hojeLocal()): number | null {
  const ate = ideia.janela?.ate;
  if (!ate) return null;
  const ms = new Date(`${ate}T12:00:00`).getTime() - new Date(`${hoje}T12:00:00`).getTime();
  return Number.isFinite(ms) ? Math.round(ms / 86_400_000) : null;
}

/** A janela ja abriu e ainda nao fechou (ou nao tem inicio/fim definido daquele lado). */
export function janelaAberta(ideia: Ideia, hoje = hojeLocal()): boolean {
  const j = ideia.janela;
  if (!j || (!j.de && !j.ate)) return false;
  return (!j.de || j.de <= hoje) && (!j.ate || j.ate >= hoje);
}

/**
 * Ordem padrao das listas: urgencia e depois forca.
 * 1) janela com fim mais proximo primeiro; 2) sem prazo; 3) janela ja vencida.
 * Empate: nota de urgencia, depois nota de forca, depois a mais recente.
 */
export function ordenarIdeias(lista: Ideia[], hoje = hojeLocal()): Ideia[] {
  const grupo = (i: Ideia): [number, number] => {
    const dias = diasAteFimDaJanela(i, hoje);
    if (dias === null) return [1, 0];
    return dias >= 0 ? [0, dias] : [2, -dias];
  };
  return [...lista].sort((a, b) => {
    const [ga, da] = grupo(a);
    const [gb, db] = grupo(b);
    return (
      ga - gb ||
      da - db ||
      b.notas.urgencia - a.notas.urgencia ||
      b.notas.forca - a.notas.forca ||
      (a.criadoEm < b.criadoEm ? 1 : a.criadoEm > b.criadoEm ? -1 : 0)
    );
  });
}

export interface FiltroIdeias {
  marca?: string; // id da marca; "ambas" so as marcadas para as duas; vazio/"todas" = todas
  status?: StatusIdeia | "todos";
  tema?: string;
  pilar?: PilarIdeia | "todos";
  busca?: string;
  notaMinima?: number; // nota de forca minima
}

/** Aplica os filtros. Filtrar por uma marca tambem traz as ideias de "ambas". */
export function filtrarIdeias(lista: Ideia[], f: FiltroIdeias): Ideia[] {
  const busca = f.busca ? semAcento(f.busca) : "";
  const tema = f.tema && f.tema !== "todos" ? semAcento(f.tema) : "";
  const marca = f.marca && f.marca !== "todas" ? f.marca : "";
  return lista.filter((i) => {
    if (marca && i.marca !== marca && !(marca !== MARCA_AMBAS && i.marca === MARCA_AMBAS)) return false;
    if (f.status && f.status !== "todos" && i.status !== f.status) return false;
    if (tema && semAcento(i.tema ?? "") !== tema) return false;
    if (f.pilar && f.pilar !== "todos" && i.pilar !== f.pilar) return false;
    if (f.notaMinima && i.notas.forca < f.notaMinima) return false;
    if (busca && !semAcento(`${i.titulo} ${i.resumo} ${i.tema ?? ""}`).includes(busca)) return false;
    return true;
  });
}

// ----- Ligacoes -----

export function ligacoesDaIdeia(doc: IdeiasDoc, id: string): Ligacao[] {
  return doc.ligacoes.filter((l) => l.de === id || l.para === id);
}

/** Ligacao entre as duas ideias, em qualquer sentido. */
export function ligacaoEntre(doc: IdeiasDoc, a: string, b: string): Ligacao | undefined {
  return doc.ligacoes.find((l) => (l.de === a && l.para === b) || (l.de === b && l.para === a));
}

/**
 * Liga duas ideias. Se ja estavam ligadas, so atualiza o tipo e a nota (nao cria
 * uma segunda linha entre o mesmo par).
 */
export function ligar(doc: IdeiasDoc, de: string, para: string, tipo: TipoLigacao, nota?: string, id = novoId()): Ligacao {
  if (de === para) throw new Error("Uma ideia não pode ser ligada a ela mesma.");
  if (!doc.ideias.some((i) => i.id === de) || !doc.ideias.some((i) => i.id === para)) {
    throw new Error("Uma das ideias da ligação não existe mais.");
  }
  const existente = ligacaoEntre(doc, de, para);
  const limpa = nota?.trim() || undefined;
  if (existente) {
    existente.tipo = tipo;
    // Tipos com direcao (sequencia, substitui, duplicada) seguem o sentido pedido agora.
    existente.de = de;
    existente.para = para;
    if (nota !== undefined) existente.nota = limpa;
    return existente;
  }
  const nova: Ligacao = { id, de, para, tipo, ...(limpa ? { nota: limpa } : {}) };
  doc.ligacoes.push(nova);
  return nova;
}

/** Remove a ligacao entre duas ideias. Devolve se havia. */
export function desligar(doc: IdeiasDoc, a: string, b: string): boolean {
  const antes = doc.ligacoes.length;
  doc.ligacoes = doc.ligacoes.filter((l) => !((l.de === a && l.para === b) || (l.de === b && l.para === a)));
  return doc.ligacoes.length < antes;
}

export interface ParSugerido {
  a: Ideia;
  b: Ideia;
  motivo: string; // "mesmo tema: WhatsApp" / "mesmo pilar: Utilitário"
}

/**
 * Pares de ideias com o mesmo tema ou pilar que ainda nao estao ligados, para
 * alguem (a IA) olhar se viram uma peca so. Descartadas ficam de fora. Mesmo
 * tema vem antes de mesmo pilar (e uma coincidencia mais forte).
 */
export function sugerirCombinacoes(doc: IdeiasDoc, limite = 20, filtro?: { marca?: string }): ParSugerido[] {
  const vivas = doc.ideias.filter((i) => i.status !== "descartada");
  const porTema: ParSugerido[] = [];
  const porPilar: ParSugerido[] = [];
  for (let x = 0; x < vivas.length; x++) {
    for (let y = x + 1; y < vivas.length; y++) {
      const a = vivas[x];
      const b = vivas[y];
      if (filtro?.marca && ![a, b].every((i) => i.marca === filtro.marca || i.marca === MARCA_AMBAS)) continue;
      // Marcas diferentes nao se juntam numa peca (a nao ser que uma sirva as duas).
      if (a.marca && b.marca && a.marca !== b.marca && a.marca !== MARCA_AMBAS && b.marca !== MARCA_AMBAS) continue;
      if (ligacaoEntre(doc, a.id, b.id)) continue;
      const mesmoTema = a.tema && b.tema && semAcento(a.tema) === semAcento(b.tema);
      if (mesmoTema) porTema.push({ a, b, motivo: `mesmo tema: ${a.tema}` });
      else if (a.pilar && a.pilar === b.pilar) porPilar.push({ a, b, motivo: `mesmo pilar: ${ROTULO_PILAR[a.pilar]}` });
    }
  }
  return [...porTema, ...porPilar].slice(0, limite);
}

// ----- Comentarios e status -----

export interface AutorAcao {
  nome: string;
  ia?: boolean;
}

/** Acrescenta um comentario na linha do tempo (o historico so cresce). */
export function comentar(
  ideia: Ideia,
  texto: string,
  tipo: ComentarioIdeia["tipo"],
  autor: AutorAcao,
  id = novoId()
): ComentarioIdeia | null {
  const limpo = texto.trim();
  if (!limpo) return null;
  // Mesma mutacao reaplicada (regravacao apos conflito): nao duplica o comentario.
  const existente = ideia.comentarios.find((c) => c.id === id);
  if (existente) return existente;
  const ts = agoraISO();
  const c: ComentarioIdeia = { id, autor: autor.nome, ...(autor.ia ? { ia: true } : {}), tipo, texto: limpo, em: ts };
  ideia.comentarios.push(c);
  ideia.atualizadoEm = ts;
  return c;
}

/**
 * Muda o status de uma ideia seguindo as regras:
 * - descartar exige motivo (fica em motivoDescarte e na linha do tempo);
 * - sair de "descartada" so pelo humano (a IA nunca ressuscita uma ideia);
 * - "virou_card" so quando ja existe o cardId (use cardDaIdeia + vincularCard).
 * Devolve false quando nao havia o que mudar.
 */
export function mudarStatus(
  ideia: Ideia,
  status: StatusIdeia,
  autor: AutorAcao,
  opcoes: { motivo?: string; comentarioId?: string } = {}
): boolean {
  if (ideia.status === status) return false;
  if (ideia.status === "descartada" && autor.ia) {
    throw new Error(
      `"${ideia.titulo}" foi descartada${ideia.motivoDescarte ? ` (${ideia.motivoDescarte})` : ""}. ` +
        "Ideia descartada só volta se uma pessoa mover no app."
    );
  }
  if (status === "virou_card" && !ideia.cardId) {
    throw new Error('O status "virou card" é dado ao transformar a ideia em card (ideia_para_card ou o botão "Virar card").');
  }
  const motivo = opcoes.motivo?.trim();
  if (status === "descartada" && !motivo) {
    throw new Error("Para descartar é preciso dizer o motivo (ele vira veto para o tema não ser reproposto).");
  }
  const de = ideia.status;
  ideia.status = status;
  if (status === "descartada") ideia.motivoDescarte = motivo;
  else delete ideia.motivoDescarte;
  const frase =
    status === "descartada"
      ? `Descartada: ${motivo}`
      : de === "descartada"
        ? `Reaberta: voltou para ${ROTULO_STATUS[status]}`
        : `${ROTULO_STATUS[de]} → ${ROTULO_STATUS[status]}${motivo ? `: ${motivo}` : ""}`;
  comentar(ideia, frase, "decisao", autor, opcoes.comentarioId);
  ideia.atualizadoEm = agoraISO();
  return true;
}

/** So ideia "nova" pode ser apagada; o resto se descarta (para o historico ficar). */
export function podeExcluir(ideia: Ideia): boolean {
  return ideia.status === "nova";
}

export function excluirIdeia(doc: IdeiasDoc, id: string): Ideia {
  const ideia = doc.ideias.find((i) => i.id === id);
  if (!ideia) throw new Error("Ideia não encontrada.");
  if (!podeExcluir(ideia)) {
    throw new Error(`Só dá para excluir ideia com status "Nova". "${ideia.titulo}" está em ${ROTULO_STATUS[ideia.status]}: descarte em vez de apagar.`);
  }
  doc.ideias = doc.ideias.filter((i) => i.id !== id);
  doc.ligacoes = doc.ligacoes.filter((l) => l.de !== id && l.para !== id);
  return ideia;
}

/** Ideias descartadas com o motivo: a lista de vetos que a IA consulta antes de propor. */
export function vetos(doc: IdeiasDoc): Ideia[] {
  return doc.ideias
    .filter((i) => i.status === "descartada")
    .sort((a, b) => (a.atualizadoEm < b.atualizadoEm ? 1 : -1));
}

// ----- Virar card -----

const campanhaAtiva = (c: Campanha) => c.status !== "concluida" && c.status !== "cancelada";

/**
 * Campanha padrao para a ideia virar card: a "Conteudo Geral" (tipo geral, ativa)
 * da marca da ideia. Ideia de "ambas" (ou sem marca) cai na primeira geral ativa.
 */
export function campanhaPadraoDaIdeia(board: Pick<Board, "campanhas">, ideia: Ideia): Campanha | undefined {
  const ativas = board.campanhas.filter(campanhaAtiva);
  const daMarca = ideia.marca && ideia.marca !== MARCA_AMBAS ? ativas.filter((c) => c.marca === ideia.marca) : ativas;
  return daMarca.find((c) => c.tipo === "geral") ?? daMarca[0] ?? ativas.find((c) => c.tipo === "geral") ?? ativas[0];
}

/** Data sugerida para o card: o comeco da janela (ou o fim, se ela ja abriu). Sem janela futura, nenhuma. */
export function dataSugerida(ideia: Ideia, hoje = hojeLocal()): string | undefined {
  const j = ideia.janela;
  if (j?.de && j.de >= hoje) return j.de;
  if (j?.ate && j.ate >= hoje) return j.ate;
  return undefined;
}

/** Briefing do card a partir da ideia: resumo, teste do seguidor e fontes. */
export function briefingDaIdeia(ideia: Ideia): string {
  const partes: string[] = [];
  if (ideia.resumo.trim()) partes.push(ideia.resumo.trim());
  if (ideia.testeSeguidor?.trim()) partes.push(`Teste do seguidor: ${ideia.testeSeguidor.trim()}`);
  if (ideia.janela?.de || ideia.janela?.ate) {
    const br = (iso?: string) => (iso ? iso.split("-").reverse().join("/") : "…");
    partes.push(`Janela: ${br(ideia.janela.de)} a ${br(ideia.janela.ate)}`);
  }
  const fontes = ideia.fontes.filter((f) => f.url.trim());
  if (fontes.length > 0) {
    partes.push(`Fontes:\n${fontes.map((f) => `- ${f.titulo && f.titulo !== f.url ? `${f.titulo}: ` : ""}${f.url}`).join("\n")}`);
  }
  if (ideia.referenciaUrl?.trim()) partes.push(`Referência: ${ideia.referenciaUrl.trim()}`);
  return partes.join("\n\n");
}

/**
 * Card que nasce de uma ideia: copia titulo, tipo (o 1o formato), briefing, tema
 * e data sugerida, e guarda o ideiaId (o card mostra "veio da ideia X").
 */
export function cardDaIdeia(
  ideia: Ideia,
  destino: { campanhaId: string; etapa: string; tipo?: TipoConteudo; id?: string },
  hoje = hojeLocal()
): CardConteudo {
  const ts = agoraISO();
  const tipo = destino.tipo ?? ideia.formatos[0] ?? "post";
  return {
    id: destino.id ?? novoId(),
    campanhaId: destino.campanhaId,
    titulo: ideia.titulo,
    tipo,
    canais: ["instagram"],
    etapa: destino.etapa,
    tema: ideia.tema ?? "",
    dataPublicacao: dataSugerida(ideia, hoje),
    horaPublicacao: "",
    midiaUrl: "",
    briefing: briefingDaIdeia(ideia),
    roteiro: "",
    teleprompter: "",
    legenda: "",
    responsavel: "",
    ...(ideia.referenciaUrl ? { referenciaUrl: ideia.referenciaUrl } : {}),
    ideiaId: ideia.id,
    criadoEm: ts,
    atualizadoEm: ts,
  };
}

/** Card que ja nasceu desta ideia (pelo vinculo de qualquer um dos dois lados). */
export function cardExistenteDaIdeia(board: Pick<Board, "cards">, ideia: Ideia): CardConteudo | undefined {
  return (
    (ideia.cardId ? board.cards.find((c) => c.id === ideia.cardId) : undefined) ??
    board.cards.find((c) => c.ideiaId === ideia.id)
  );
}

/** Grava o vinculo na ideia e marca "virou card" (com a decisao na linha do tempo). */
export function vincularCard(ideia: Ideia, cardId: string, autor: AutorAcao, comentarioId?: string): void {
  ideia.cardId = cardId;
  if (ideia.status !== "virou_card") {
    const de = ideia.status;
    ideia.status = "virou_card";
    delete ideia.motivoDescarte;
    comentar(ideia, `${ROTULO_STATUS[de]} → Virou card`, "decisao", autor, comentarioId);
  }
  ideia.atualizadoEm = agoraISO();
}

/** Media simples das notas boas (forca, democratico, urgencia) menos o peso do esforco: 0 a 5. */
export function pontuacao(ideia: Ideia): number {
  const n = ideia.notas;
  const bruto = (n.forca * 2 + n.democratico + n.urgencia + (6 - n.esforco)) / 5;
  return Math.round(bruto * 10) / 10;
}
