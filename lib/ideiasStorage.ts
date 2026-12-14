/**
 * Camada de dados do Mapa de Ideias (mesmo padrao de lib/contagensStorage.ts).
 *
 * - Sem Supabase: localStorage (chave unica).
 * - Com Supabase: uma linha propria na tabela boards, id "ideias:<org>"
 *   (reaproveita a tabela e o RLS por organizacao; nao incha o quadro principal).
 *
 * Diferente das contagens, aqui a gravacao e "le, altera, grava se ninguem
 * mexeu" (a mesma do MCP, mcp/kando.ts): a IA escreve neste documento ao mesmo
 * tempo que a pessoa aprova pelo celular, e uma gravacao cega apagaria o que a
 * outra ponta acabou de fazer. A versao e o `atualizado_em` da linha.
 */

import type { IdeiasDoc } from "./types";
import { normalizarIdeiasDoc } from "./ideias";
import { ideiasDeExemplo } from "./ideiasExemplo";
import { criarClienteNavegador, supabaseConfigurado } from "./supabase/client";

const idLinha = (orgId: string) => `ideias:${orgId}`;
const CHAVE_LOCAL = "kando:ideias"; // modo sem login
const VERSAO_LOCAL = "local";
const CHAVE_EXEMPLO = "kando:ideias:exemplo-v1"; // as ideias de exemplo ja entraram neste navegador

export interface IdeiasLidas {
  doc: IdeiasDoc;
  versao: string | null; // null = a linha ainda nao existe
}

export type ResultadoGravar = { ok: true; versao: string } | { ok: false };

function temLocalStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function lerLocal(): IdeiasLidas {
  if (!temLocalStorage()) return { doc: normalizarIdeiasDoc(null), versao: VERSAO_LOCAL };
  try {
    const bruto = window.localStorage.getItem(CHAVE_LOCAL);
    const doc = normalizarIdeiasDoc(bruto ? JSON.parse(bruto) : null);
    // Modo local: as ideias de exemplo entram uma vez so (como o quadro de exemplo
    // de lib/seed.ts), junto com o que a pessoa ja tiver criado neste navegador.
    if (!window.localStorage.getItem(CHAVE_EXEMPLO)) {
      const exemplo = ideiasDeExemplo();
      const tem = new Set(doc.ideias.map((i) => i.id));
      doc.ideias.push(...exemplo.ideias.filter((i) => !tem.has(i.id)));
      doc.ligacoes.push(...exemplo.ligacoes.filter((l) => !doc.ligacoes.some((x) => x.id === l.id)));
      doc.temas = [...new Set([...doc.temas, ...exemplo.temas])];
      window.localStorage.setItem(CHAVE_LOCAL, JSON.stringify(doc));
      window.localStorage.setItem(CHAVE_EXEMPLO, "1");
    }
    return { doc, versao: VERSAO_LOCAL };
  } catch {
    return { doc: normalizarIdeiasDoc(null), versao: VERSAO_LOCAL };
  }
}

/**
 * Le o documento de ideias da organizacao e a versao dele. No Supabase, um erro
 * de leitura e PROPAGADO (nao vira "documento vazio"): quem chama nao pode gravar
 * por cima de dados que nao conseguiu ler.
 */
export async function lerIdeias(orgId: string): Promise<IdeiasLidas> {
  if (!supabaseConfigurado()) return lerLocal();
  const sb = criarClienteNavegador();
  const { data, error } = await sb
    .from("boards")
    .select("dados, atualizado_em")
    .eq("id", idLinha(orgId))
    .maybeSingle();
  if (error) throw error;
  return {
    doc: normalizarIdeiasDoc(data?.dados ?? null),
    versao: (data?.atualizado_em as string | undefined) ?? null,
  };
}

/**
 * Grava o documento SE a linha ainda estiver na versao lida. Devolve a versao
 * nova, ou `ok: false` quando outra pessoa (ou a IA) gravou no meio: ai quem
 * chama rele, reaplica a mudanca e tenta de novo.
 */
export async function gravarIdeias(
  orgId: string,
  doc: IdeiasDoc,
  versao: string | null,
  clienteId: string
): Promise<ResultadoGravar> {
  if (!supabaseConfigurado()) {
    if (temLocalStorage()) window.localStorage.setItem(CHAVE_LOCAL, JSON.stringify(doc));
    return { ok: true, versao: VERSAO_LOCAL };
  }
  const sb = criarClienteNavegador();
  const linha = { dados: doc, cliente_id: clienteId, org_id: orgId, atualizado_em: new Date().toISOString() };

  if (versao === null) {
    const { data, error } = await sb.from("boards").insert({ id: idLinha(orgId), ...linha }).select("atualizado_em");
    if (!error) return { ok: true, versao: (data?.[0]?.atualizado_em as string | undefined) ?? linha.atualizado_em };
    if (error.code === "23505") return { ok: false }; // alguem criou a linha no meio
    throw error;
  }

  const { data, error } = await sb
    .from("boards")
    .update(linha)
    .eq("id", idLinha(orgId))
    .eq("atualizado_em", versao)
    .select("atualizado_em");
  if (error) throw error;
  const nova = data?.[0]?.atualizado_em as string | undefined;
  return nova ? { ok: true, versao: nova } : { ok: false };
}

/**
 * Avisa quando o documento de ideias muda no banco (outro aparelho, um colega ou
 * a IA pelo MCP). So avisa: quem assina rele do banco (o payload do realtime pode
 * vir cortado). Devolve uma funcao para cancelar.
 */
export function assinarIdeias(orgId: string, aoMudar: () => void): (() => void) | undefined {
  if (!supabaseConfigurado()) return undefined;
  const sb = criarClienteNavegador();
  const id = idLinha(orgId);
  const canal = sb
    .channel(`boards-${id}`)
    .on("postgres_changes", { event: "*", schema: "public", table: "boards", filter: `id=eq.${id}` }, () => aoMudar())
    .subscribe();
  return () => {
    void sb.removeChannel(canal);
  };
}
