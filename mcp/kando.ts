/**
 * Acesso aos dados do Kando para o MCP: as mesmas linhas e regras do app.
 *
 * - Quadro: linha `principal:<org>` da tabela boards (campanhas, cards, etapas).
 * - Horas: linha `apontamentos:<org>` (registros) e a minha linha em timers_ativos.
 * - Ideias: linha `ideias:<org>` (ideias, ligacoes e temas do Mapa de Ideias).
 *
 * Toda escrita e "le, altera, grava se ninguem mexeu": grava com a versao lida
 * (atualizado_em); se o app salvou no meio, rele e aplica de novo. Assim o MCP
 * nunca apaga uma edicao feita no app ao mesmo tempo. O login e o do usuario
 * (RLS do Supabase): o MCP so ve e altera o que a pessoa ja pode no app.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  ApontamentosDoc,
  Board,
  CardConteudo,
  Checkpoint,
  EtapaOrg,
  IdeiasDoc,
  RegistroTempo,
  TimerAtivo,
  TimerParado,
} from "../lib/types.ts";
import { docVazio, normalizarIdeiasDoc } from "../lib/ideias.ts";
import { armazenamentoDeSessao, lerConfig, type ConfigKando } from "./config.ts";

// Mesmas etapas padrao do app (lib/config.ts), para quadros sem etapas proprias.
export const ETAPAS_PADRAO: EtapaOrg[] = [
  { id: "ideias", titulo: "Ideias", descricao: "Backlog de pautas", inicial: true },
  { id: "briefing", titulo: "Briefing e Roteiro", descricao: "Pauta definida, gancho e estrutura" },
  { id: "producao", titulo: "Em Produção", descricao: "Design ou edição em andamento" },
  { id: "revisao", titulo: "Revisão de Marca", descricao: "Checagem final de copy e arte" },
  { id: "aprovado", titulo: "Aprovado e Agendado", descricao: "Pronto, com data de publicação" },
  { id: "publicado", titulo: "Publicado", descricao: "Já no ar", postado: true },
];

const CLIENTE_ID = "mcp-claude"; // marca as escritas do MCP (o app recarrega ao ver outro cliente)
const TENTATIVAS = 4;
const MIN_SEM_PROJETO_MS = 60_000; // igual ao app: timer sem projeto parado logo, sem notas, e descartado

export const agora = () => new Date().toISOString();
export const gerarId = () => crypto.randomUUID();

/** Texto sem acento e em minusculas (para achar campanha/etapa/card pelo nome). */
export function normalizar(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

// ----- Etapas (as da organizacao, ou as padrao) -----

export function etapasDe(b: Board): EtapaOrg[] {
  return b.etapas && b.etapas.length > 0 ? b.etapas : ETAPAS_PADRAO;
}
export function postadoIdDe(b: Board): string {
  const e = etapasDe(b);
  return (e.find((x) => x.postado) ?? e[e.length - 1]).id;
}
export function inicialIdDe(b: Board): string {
  const e = etapasDe(b);
  return (e.find((x) => x.inicial) ?? e[0]).id;
}

/** Acha a etapa pelo id ou pelo nome (sem acento, aceita parte do nome). */
export function acharEtapa(b: Board, ref: string): EtapaOrg {
  const etapas = etapasDe(b);
  const n = normalizar(ref);
  const achada =
    etapas.find((e) => e.id === ref) ??
    etapas.find((e) => normalizar(e.titulo) === n) ??
    etapas.find((e) => normalizar(e.titulo).includes(n));
  if (!achada) throw new Error(`Etapa "${ref}" nao existe. Etapas: ${etapas.map((e) => e.titulo).join(", ")}.`);
  return achada;
}

/**
 * Muda a etapa de um card colocando-o no topo da nova coluna (igual ao app).
 * Entrar em Publicado carimba postadoEm; sair limpa.
 */
export function definirEtapa(b: Board, cardId: string, etapa: string): CardConteudo {
  const ordem = etapasDe(b).map((e) => e.id);
  const postado = postadoIdDe(b);
  const alvo = b.cards.find((c) => c.id === cardId);
  if (!alvo) throw new Error(`Card ${cardId} nao encontrado.`);
  const atualizado: CardConteudo = {
    ...alvo,
    etapa,
    postadoEm: etapa === postado ? alvo.postadoEm ?? agora() : undefined,
    atualizadoEm: agora(),
  };
  // Agrupa por etapa, tira da coluna atual, poe no topo da nova e acha de volta.
  const grupos = new Map<string, CardConteudo[]>(ordem.map((e) => [e, []]));
  for (const c of b.cards) {
    if (c.id === cardId) continue;
    (grupos.get(c.etapa) ?? grupos.get(ordem[0]))?.push(c);
  }
  grupos.get(etapa)?.unshift(atualizado);
  b.cards = ordem.flatMap((e) => grupos.get(e) ?? []);
  return atualizado;
}

// ----- Horas (mesmas contas do app: lib/apontamentos.ts) -----

export function duracaoMs(r: { inicio: string; fim: string; pausaMs?: number }): number {
  const ms = new Date(r.fim).getTime() - new Date(r.inicio).getTime() - (r.pausaMs ?? 0);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function tempoTrabalhadoMs(t: TimerAtivo, agoraMs = Date.now()): number {
  const emPausa = t.pausadoEm ? Math.max(0, agoraMs - new Date(t.pausadoEm).getTime()) : 0;
  const ms = agoraMs - new Date(t.inicio).getTime() - (t.pausaMs ?? 0) - emPausa;
  return ms > 0 ? ms : 0;
}

export function formatarDuracao(ms: number): string {
  const min = Math.round(ms / 60_000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  if (h > 0) return m > 0 ? `${h}h ${m}min` : `${h}h`;
  return `${m}min`;
}

/** Dia local (yyyy-mm-dd) de uma data. */
export function diaLocal(d: Date | string): string {
  const x = typeof d === "string" ? new Date(d) : d;
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${dois(x.getMonth() + 1)}-${dois(x.getDate())}`;
}

export function horaLocal(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Fecha um timer como registro (igual ao parar do app): soma a pausa em aberto
 * e marca ela na linha do tempo. Devolve null quando nao ha o que gravar.
 */
export function registroDoTimer(t: TimerAtivo, fimISO: string): RegistroTempo | null {
  let pausaTotal = t.pausaMs ?? 0;
  const checkpoints: Checkpoint[] = [...(t.checkpoints ?? [])];
  if (t.pausadoEm) {
    const dur = Math.max(0, new Date(fimISO).getTime() - new Date(t.pausadoEm).getTime());
    pausaTotal += dur;
    checkpoints.push({ id: gerarId(), em: t.pausadoEm, texto: `Pausa de ${formatarDuracao(dur)}`, pausaMs: dur });
  }
  const ts = agora();
  const reg: RegistroTempo = {
    id: gerarId(),
    cardId: t.cardId,
    inicio: t.inicio,
    fim: fimISO,
    nota: t.nota,
    checkpoints: checkpoints.length > 0 ? checkpoints : undefined,
    pausaMs: pausaTotal > 0 ? pausaTotal : undefined,
    autorId: t.autorId,
    autorNome: t.autorNome,
    criadoEm: ts,
    atualizadoEm: ts,
  };
  const dur = duracaoMs(reg);
  if (dur <= 0) return null;
  if (!t.cardId && checkpoints.length === 0 && dur < MIN_SEM_PROJETO_MS) return null;
  return reg;
}

function ehTimerParado(d: unknown): d is TimerParado {
  return Boolean(d && typeof d === "object" && (d as TimerParado).parado === true);
}
function ehTimerAtivo(d: unknown): d is TimerAtivo {
  const t = d as TimerAtivo | null;
  return Boolean(t && typeof t.cardId === "string" && typeof t.inicio === "string");
}

// ----- Conexao -----

export interface Organizacao {
  id: string;
  nome: string;
  papel: string;
}

export class Kando {
  readonly sb: SupabaseClient;
  readonly config: ConfigKando;
  private usuario: { id: string; email: string } | null = null;

  private constructor(sb: SupabaseClient, config: ConfigKando) {
    this.sb = sb;
    this.config = config;
  }

  /** Conecta com a sessao do perfil (criada por `node mcp/entrar.ts`). */
  static conectar(perfil: string): Kando {
    const config = lerConfig();
    const armazenamento = armazenamentoDeSessao(perfil);
    if (!config || !armazenamento.existe()) {
      throw new Error(
        `O Kando ainda nao esta conectado neste computador (perfil "${perfil}"). ` +
          `Rode no terminal: node mcp/entrar.ts  (na pasta do projeto do Kando) e reinicie o cliente.`
      );
    }
    const sb = createClient(config.supabaseUrl, config.chavePublica, {
      auth: { storage: armazenamento, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
    });
    return new Kando(sb, config);
  }

  /** Usuario logado (renova a sessao se precisar). */
  async eu(): Promise<{ id: string; email: string }> {
    if (this.usuario) return this.usuario;
    const { data, error } = await this.sb.auth.getUser();
    if (error || !data.user) {
      throw new Error("A sessao do Kando expirou. Rode de novo: node mcp/entrar.ts");
    }
    this.usuario = { id: data.user.id, email: data.user.email ?? "" };
    return this.usuario;
  }

  async organizacoes(): Promise<Organizacao[]> {
    const eu = await this.eu();
    const { data, error } = await this.sb
      .from("org_members")
      .select("papel, organizations(id, nome)")
      .eq("user_id", eu.id);
    if (error) throw error;
    return ((data ?? []) as unknown as { papel: string; organizations: { id: string; nome: string } | null }[])
      .filter((l) => l.organizations)
      .map((l) => ({ id: l.organizations!.id, nome: l.organizations!.nome, papel: l.papel }));
  }

  /** Organizacao pelo id ou nome; sem dizer, a padrao (ou a unica). */
  async organizacao(ref?: string): Promise<Organizacao> {
    const orgs = await this.organizacoes();
    if (orgs.length === 0) throw new Error("Este login nao participa de nenhuma organizacao no Kando.");
    if (!ref) return orgs.find((o) => o.id === this.config.organizacaoPadrao) ?? orgs[0];
    const n = normalizar(ref);
    const achada = orgs.find((o) => o.id === ref) ?? orgs.find((o) => normalizar(o.nome).includes(n));
    if (!achada) throw new Error(`Organizacao "${ref}" nao encontrada. Suas: ${orgs.map((o) => o.nome).join(", ")}.`);
    return achada;
  }

  link(caminho: string): string {
    return `${this.config.appUrl}${caminho}`;
  }

  // ----- Documentos (le, altera, grava se ninguem mexeu) -----

  private async lerDoc<T>(id: string): Promise<{ dados: T | null; versao: string | null }> {
    const { data, error } = await this.sb.from("boards").select("dados, atualizado_em").eq("id", id).maybeSingle();
    if (error) throw error;
    return { dados: (data?.dados as T) ?? null, versao: (data?.atualizado_em as string) ?? null };
  }

  private async alterarDoc<T, R>(
    id: string,
    orgId: string,
    vazio: () => T,
    mutar: (dados: T) => R
  ): Promise<R> {
    for (let tentativa = 0; tentativa < TENTATIVAS; tentativa++) {
      const { dados, versao } = await this.lerDoc<T>(id);
      const doc = dados ?? vazio();
      const resultado = mutar(doc);
      const linha = { dados: doc, cliente_id: CLIENTE_ID, org_id: orgId, atualizado_em: agora() };
      if (versao === null) {
        const { error } = await this.sb.from("boards").insert({ id, ...linha });
        if (!error) return resultado;
        if (error.code !== "23505") throw error; // 23505: alguem criou a linha no meio; tenta de novo
      } else {
        const { data, error } = await this.sb
          .from("boards")
          .update(linha)
          .eq("id", id)
          .eq("atualizado_em", versao)
          .select("id");
        if (error) throw error;
        if ((data ?? []).length > 0) return resultado;
      }
      // Alguem salvou no meio: rele e aplica de novo.
    }
    throw new Error("O quadro esta sendo alterado ao mesmo tempo por outra pessoa. Tente de novo em instantes.");
  }

  async lerBoard(orgId: string): Promise<Board> {
    const { dados } = await this.lerDoc<Board>(`principal:${orgId}`);
    return normalizarBoard(dados);
  }

  alterarBoard<R>(orgId: string, mutar: (b: Board) => R): Promise<R> {
    return this.alterarDoc<Board, R>(`principal:${orgId}`, orgId, () => normalizarBoard(null), (b) => {
      const normal = normalizarBoard(b);
      Object.assign(b, normal);
      return mutar(b);
    });
  }

  async lerRegistros(orgId: string): Promise<RegistroTempo[]> {
    const { dados } = await this.lerDoc<ApontamentosDoc>(`apontamentos:${orgId}`);
    return Array.isArray(dados?.registros) ? dados!.registros : [];
  }

  alterarRegistros<R>(orgId: string, mutar: (regs: RegistroTempo[]) => R): Promise<R> {
    return this.alterarDoc<ApontamentosDoc, R>(`apontamentos:${orgId}`, orgId, () => ({ registros: [] }), (doc) => {
      if (!Array.isArray(doc.registros)) doc.registros = [];
      return mutar(doc.registros);
    });
  }

  // ----- Mapa de Ideias (linha propria, para nao inchar o quadro principal) -----

  async lerIdeias(orgId: string): Promise<IdeiasDoc> {
    const { dados } = await this.lerDoc<IdeiasDoc>(`ideias:${orgId}`);
    return normalizarIdeiasDoc(dados);
  }

  alterarIdeias<R>(orgId: string, mutar: (doc: IdeiasDoc) => R): Promise<R> {
    return this.alterarDoc<IdeiasDoc, R>(`ideias:${orgId}`, orgId, docVazio, (doc) => {
      Object.assign(doc, normalizarIdeiasDoc(doc));
      return mutar(doc);
    });
  }

  // ----- Meu timer (a linha que os aparelhos do app sincronizam) -----

  async lerMeuTimer(orgId: string): Promise<TimerAtivo | null> {
    const eu = await this.eu();
    const { data, error } = await this.sb
      .from("timers_ativos")
      .select("dados")
      .eq("org_id", orgId)
      .eq("user_id", eu.id)
      .maybeSingle();
    if (error) throw error;
    const d = (data as { dados?: unknown } | null)?.dados;
    return ehTimerAtivo(d) && !ehTimerParado(d) ? d : null;
  }

  async gravarMeuTimer(orgId: string, estado: TimerAtivo | TimerParado): Promise<void> {
    const eu = await this.eu();
    const { error } = await this.sb.from("timers_ativos").upsert({
      org_id: orgId,
      user_id: eu.id,
      dados: estado,
      atualizado_em: agora(),
    });
    if (error) throw error;
  }

  /**
   * Para o meu timer: grava o registro (se ainda nao foi gravado) e publica o
   * "parei", que faz os aparelhos com o app aberto encerrarem o timer sem gravar
   * de novo. Devolve o registro gravado (ou null se nao havia o que gravar).
   */
  async pararMeuTimer(orgId: string, t: TimerAtivo): Promise<RegistroTempo | null> {
    const fim = agora();
    const reg = registroDoTimer(t, fim);
    if (reg) {
      await this.alterarRegistros(orgId, (regs) => {
        const jaGravado = regs.some((r) => r.autorId === t.autorId && r.inicio === t.inicio);
        if (!jaGravado) regs.unshift(reg);
      });
    }
    await this.gravarMeuTimer(orgId, { parado: true, em: fim, inicioParado: t.inicio });
    return reg;
  }
}

/** Garante a forma minima do quadro (dados antigos ou linha vazia). */
function normalizarBoard(b: Board | null): Board {
  return {
    ...(b ?? {}),
    marcas: b?.marcas ?? [],
    campanhas: Array.isArray(b?.campanhas) ? b!.campanhas : [],
    cards: Array.isArray(b?.cards) ? b!.cards : [],
  } as Board;
}
