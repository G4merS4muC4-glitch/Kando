"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Ban, CalendarClock, Check, ChevronRight, ExternalLink, PartyPopper, SkipForward } from "lucide-react";
import { CHAVES_NOTA, ROTULO_FORMATO, ROTULO_NOTA, ROTULO_PILAR } from "@/lib/ideias";
import type { Ideia, StatusIdeia } from "@/lib/types";
import { CLASSE_CAMPO, Estrelas, SeloIA, SeloStatus, resumoJanela, useMarcaDaIdeia } from "./comuns";

/**
 * Revisao rapida: uma ideia por tela, para decidir com o polegar. Aprovar,
 * Descartar (pede o motivo em 1 linha) ou Pular. O que for escrito no campo de
 * comentario vai junto com a decisao. E a tela de aprovar pelo iPhone.
 */
export default function RevisaoRapida({
  ideias,
  onDecidir,
  onComentar,
  onAbrir,
}: {
  ideias: Ideia[]; // ja filtradas e na ordem padrao
  onDecidir: (id: string, status: StatusIdeia, motivo?: string) => string | null;
  onComentar: (id: string, texto: string) => void;
  onAbrir: (id: string) => void;
}) {
  const marcaDe = useMarcaDaIdeia();
  const [puladas, setPuladas] = useState<string[]>([]);
  const [comentario, setComentario] = useState("");
  const [descartando, setDescartando] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [feitas, setFeitas] = useState(0);
  const campoMotivo = useRef<HTMLInputElement>(null);
  const rolagem = useRef<HTMLDivElement>(null);

  // Fila: o que ainda espera decisao (nova ou em analise), menos o que foi pulado.
  const pendentes = useMemo(() => ideias.filter((i) => i.status === "nova" || i.status === "em_analise"), [ideias]);
  const fila = useMemo(() => pendentes.filter((i) => !puladas.includes(i.id)), [pendentes, puladas]);
  const atual = fila[0];

  // Ideia nova na tela: limpa o rascunho e volta ao topo.
  useEffect(() => {
    setComentario("");
    setMotivo("");
    setDescartando(false);
    rolagem.current?.scrollTo({ top: 0 });
  }, [atual?.id]);

  useEffect(() => {
    if (descartando) campoMotivo.current?.focus();
  }, [descartando]);

  function guardarComentario(id: string) {
    if (comentario.trim()) onComentar(id, comentario.trim());
  }

  function aprovar() {
    if (!atual) return;
    guardarComentario(atual.id);
    if (!onDecidir(atual.id, "aprovada")) setFeitas((n) => n + 1);
  }

  function descartar() {
    if (!atual || !motivo.trim()) return;
    guardarComentario(atual.id);
    if (!onDecidir(atual.id, "descartada", motivo.trim())) setFeitas((n) => n + 1);
  }

  function pular() {
    if (!atual) return;
    guardarComentario(atual.id);
    setPuladas((p) => [...p, atual.id]);
  }

  if (!atual) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 px-6 pb-24 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-full bg-marca-verdeClaro text-marca-verdeEscuro">
          <PartyPopper size={26} aria-hidden />
        </span>
        <p className="text-base font-bold text-marca-azulEscuro">
          {pendentes.length === 0 ? "Nada esperando decisão" : "Você passou por todas"}
        </p>
        <p className="max-w-xs text-sm text-marca-cinza">
          {pendentes.length === 0
            ? feitas > 0
              ? `${feitas} ideia(s) decidida(s) agora. Quando a IA mapear mais, elas aparecem aqui.`
              : "Quando chegarem ideias novas, elas aparecem aqui para aprovar ou descartar."
            : `${pendentes.length} ficou(aram) para depois.`}
        </p>
        {pendentes.length > 0 && (
          <button
            type="button"
            onClick={() => setPuladas([])}
            className="pressionavel mt-1 min-h-[44px] rounded-marca bg-marca-azulEscuro px-5 text-sm font-bold text-white"
          >
            Rever as puladas
          </button>
        )}
      </div>
    );
  }

  const marca = marcaDe(atual.marca);
  const janela = resumoJanela(atual);
  const ultimos = atual.comentarios.slice(-3).reverse();
  const posicao = pendentes.length - fila.length + 1;

  return (
    <div className="mx-auto flex h-full w-full max-w-xl flex-col">
      {/* Progresso da fila */}
      <div className="flex items-center gap-3 px-4 pb-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-marca-cinza/20" aria-hidden>
          <div
            className="h-full rounded-full bg-marca-laranja transition-[width] duration-500 ease-suave"
            style={{ width: `${((posicao - 1) / Math.max(1, pendentes.length)) * 100}%` }}
          />
        </div>
        <span className="text-xs font-semibold tabular-nums text-marca-cinza">
          {posicao} de {pendentes.length}
        </span>
      </div>

      <div ref={rolagem} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
        <article
          key={atual.id}
          className="relative overflow-hidden rounded-[1.25rem] border border-marca-cinza/20 bg-white p-5 shadow-card motion-safe:animate-entraDir"
        >
          <span className="absolute inset-x-0 top-0 h-1.5" style={{ backgroundColor: marca.cor }} aria-hidden />
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[11px] font-bold uppercase tracking-wide">
            <span style={{ color: marca.cor }}>{marca.nome}</span>
            {atual.formatos.map((f) => (
              <span key={f} className="text-marca-cinza">
                {ROTULO_FORMATO[f] ?? f}
              </span>
            ))}
            {atual.origem === "ia" && <SeloIA />}
            <span className="ml-auto normal-case tracking-normal">
              <SeloStatus status={atual.status} />
            </span>
          </div>

          <h2 className="mt-3 text-[1.35rem] font-bold leading-tight text-marca-azulEscuro">{atual.titulo || "Sem título"}</h2>

          {(atual.tema || atual.pilar || janela) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-marca-cinza">
              {atual.tema && <span>{atual.tema}</span>}
              {atual.pilar && <span>{ROTULO_PILAR[atual.pilar]}</span>}
              {janela && (
                <span
                  className={`inline-flex items-center gap-1 ${
                    janela.alerta === "vencida" ? "text-marca-vermelho" : janela.alerta === "perto" ? "text-marca-laranja" : ""
                  }`}
                >
                  <CalendarClock size={13} aria-hidden /> {janela.texto}
                </span>
              )}
            </div>
          )}

          {atual.resumo && <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-marca-preto">{atual.resumo}</p>}

          {atual.testeSeguidor && (
            <div className="mt-3 rounded-marca bg-marca-branco px-3 py-2.5">
              <p className="text-[11px] font-bold uppercase tracking-wide text-marca-azulEscuro">Teste do seguidor</p>
              <p className="mt-0.5 text-sm text-marca-preto">{atual.testeSeguidor}</p>
            </div>
          )}

          <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-2">
            {CHAVES_NOTA.map((c) => (
              <div key={c} className="flex items-center justify-between gap-2">
                <dt className="text-xs font-semibold text-marca-cinza">{ROTULO_NOTA[c]}</dt>
                <dd>
                  <Estrelas valor={atual.notas[c]} tamanho={13} rotulo={ROTULO_NOTA[c]} cor={c === "esforco" ? "#044B8C" : undefined} />
                </dd>
              </div>
            ))}
          </dl>

          {atual.fontes.length > 0 && (
            <ul className="mt-4 space-y-1">
              {atual.fontes.map((f, n) => (
                <li key={n}>
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex max-w-full items-center gap-1.5 text-sm font-semibold text-marca-azulClaro hover:underline"
                  >
                    <ExternalLink size={13} className="shrink-0" aria-hidden />
                    <span className="truncate">{f.titulo || f.url}</span>
                  </a>
                </li>
              ))}
            </ul>
          )}

          {ultimos.length > 0 && (
            <ul className="mt-4 space-y-2 border-t border-marca-cinza/20 pt-3">
              {ultimos.map((c) => (
                <li key={c.id} className="text-sm text-marca-preto">
                  <span className="mr-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-marca-cinza">
                    {c.ia ? <SeloIA /> : c.autor.split("@")[0]}
                  </span>
                  {c.texto}
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            onClick={() => onAbrir(atual.id)}
            className="mt-4 inline-flex min-h-[40px] items-center gap-1 text-sm font-semibold text-marca-azulClaro"
          >
            Ver tudo e editar <ChevronRight size={15} aria-hidden />
          </button>
        </article>

        <label className="mt-3 block">
          <span className="sr-only">Comentário</span>
          <textarea
            value={comentario}
            onChange={(e) => setComentario(e.target.value)}
            rows={2}
            placeholder="Comentário (opcional): vai junto com a decisão"
            className={CLASSE_CAMPO}
          />
        </label>
      </div>

      {/* Acoes: grandes, ao alcance do polegar. No celular sobra um respiro para
          o botao do timer, que sobe da barra de navegacao. */}
      <div className="border-t border-marca-cinza/20 bg-white/95 px-4 pb-8 pt-3 backdrop-blur espacoso:rounded-b-marca espacoso:pb-3">
        {descartando ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              descartar();
            }}
            className="space-y-2"
          >
            <input
              ref={campoMotivo}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Motivo do descarte (vira veto para a IA)"
              aria-label="Motivo do descarte"
              maxLength={200}
              className={CLASSE_CAMPO}
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDescartando(false)}
                className="pressionavel min-h-[52px] flex-1 rounded-marca border border-marca-cinza/40 text-sm font-semibold text-marca-preto"
              >
                Voltar
              </button>
              <button
                type="submit"
                disabled={!motivo.trim()}
                className="pressionavel flex min-h-[52px] flex-[2] items-center justify-center gap-2 rounded-marca bg-marca-vermelho text-base font-bold text-white disabled:opacity-40"
              >
                <Ban size={18} aria-hidden /> Descartar
              </button>
            </div>
          </form>
        ) : (
          <div className="grid grid-cols-[1fr_auto_1fr] gap-2">
            <button
              type="button"
              onClick={() => setDescartando(true)}
              className="pressionavel flex min-h-[56px] items-center justify-center gap-2 rounded-marca border-2 border-marca-vermelho/70 text-base font-bold text-marca-vermelho transition-colors hover:bg-marca-vermelho/5"
            >
              <Ban size={19} aria-hidden /> Descartar
            </button>
            <button
              type="button"
              onClick={pular}
              className="pressionavel flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-marca px-4 text-xs font-semibold text-marca-cinza transition-colors hover:bg-marca-branco"
            >
              <SkipForward size={18} aria-hidden /> Pular
            </button>
            <button
              type="button"
              onClick={aprovar}
              className="pressionavel flex min-h-[56px] items-center justify-center gap-2 rounded-marca bg-marca-verde text-base font-bold text-white transition-colors hover:bg-marca-verdeEscuro"
            >
              <Check size={20} strokeWidth={2.6} aria-hidden /> Aprovar
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
