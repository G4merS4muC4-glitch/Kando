"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Link2, Maximize, Minus, Plus, Trash2, X } from "lucide-react";
import { ROTULO_LIGACAO, TIPOS_LIGACAO } from "@/lib/ideias";
import type { Ideia, Ligacao, TipoLigacao } from "@/lib/types";
import SeletorOpcao from "@/components/SeletorOpcao";
import { useMarcaDaIdeia } from "./comuns";
import { previaDaIdeia } from "./PreviaIdeia";

interface Vista {
  x: number;
  y: number;
  k: number; // zoom
}
interface Ponto {
  x: number;
  y: number;
}

const K_MIN = 0.3;
const K_MAX = 2.5;
const PASSO_X = 210;
const PASSO_Y = 170;
const TOQUE_PX = 6; // mexeu menos que isso: foi toque, nao arraste

const ESTILO_LIGACAO: Record<TipoLigacao, { cor: string; traco?: string; seta: boolean }> = {
  combina: { cor: "#FA611E", seta: false },
  sequencia: { cor: "#044B8C", seta: true },
  substitui: { cor: "#EC1313", traco: "8 6", seta: true },
  duplicada: { cor: "#8790AB", traco: "2 6", seta: false },
};

const raio = (i: Ideia) => 16 + i.notas.forca * 5; // tamanho = forca
const limitar = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Quebra o titulo em ate 2 linhas curtas para caber embaixo do no. */
function linhasDoTitulo(titulo: string): string[] {
  const palavras = (titulo || "Sem título").split(/\s+/);
  const linhas: string[] = [];
  let atual = "";
  for (const p of palavras) {
    if ((atual + " " + p).trim().length > 22 && atual) {
      linhas.push(atual);
      atual = p;
      if (linhas.length === 2) break;
    } else atual = (atual + " " + p).trim();
  }
  if (linhas.length < 2 && atual) linhas.push(atual);
  const usou = linhas.join(" ").length;
  if (usou < (titulo || "").trim().length && linhas.length > 0) linhas[linhas.length - 1] = `${linhas[linhas.length - 1].slice(0, 20)}…`;
  return linhas;
}

/**
 * Mapa das ideias: cada ideia e um no (cor da marca, tamanho pela forca) e cada
 * ligacao uma linha. Arrastar o fundo move o mapa; a roda do mouse (ou a pinca,
 * no celular) da zoom; arrastar um no guarda a posicao dele. No modo "Ligar",
 * tocar em duas ideias cria a ligacao; tocar numa linha deixa trocar o tipo ou
 * remover. SVG puro, sem biblioteca.
 */
export default function MapaIdeias({
  ideias,
  todas,
  ligacoes,
  onAbrir,
  onMover,
  onLigar,
  onDesligar,
  comBarra = false,
}: {
  ideias: Ideia[]; // as visiveis (filtradas)
  todas: Ideia[]; // todas, para a posicao automatica nao pular ao filtrar
  ligacoes: Ligacao[];
  onAbrir: (id: string) => void;
  /** Recebe a ideia arrastada e, junto, as que ainda estavam na grade automatica. */
  onMover: (posicoes: Record<string, Ponto>) => void;
  onLigar: (de: string, para: string, tipo: TipoLigacao) => void;
  onDesligar: (a: string, b: string) => void;
  comBarra?: boolean; // a barra da pagina flutua por cima: os botoes do mapa descem
}) {
  const marcaDe = useMarcaDaIdeia();
  const svgRef = useRef<SVGSVGElement>(null);
  const [vista, setVista] = useState<Vista>({ x: 40, y: 40, k: 1 });
  const vistaRef = useRef(vista);
  vistaRef.current = vista;
  const [movendo, setMovendo] = useState<{ id: string; pos: Ponto } | null>(null);
  const [modoLigar, setModoLigar] = useState(false);
  const [tipoLigar, setTipoLigar] = useState<TipoLigacao>("combina");
  const [origem, setOrigem] = useState<string | null>(null);
  const [ligacaoSel, setLigacaoSel] = useState<string | null>(null);
  // Colunas da grade automatica: quantas cabem na largura da tela (2 no celular),
  // para o mapa abrir com os nos num tamanho que da para ler e tocar.
  const [colunas, setColunas] = useState<number | null>(null);
  useEffect(() => {
    const largura = svgRef.current?.getBoundingClientRect().width ?? 1000;
    setColunas(limitar(Math.floor(largura / PASSO_X), 2, 6));
  }, []);

  // Posicao de cada ideia: a salva, ou uma casa fixa na grade automatica. A casa
  // vem do indice da ideia na ordem de criacao (e nao de um contador das que
  // estao sem posicao), para ninguem mudar de lugar quando outra e arrastada
  // ou quando o filtro muda.
  const posicoes = useMemo(() => {
    const mapa = new Map<string, Ponto>();
    const cols = colunas ?? 5;
    [...todas].reverse().forEach((i, idx) => {
      mapa.set(i.id, i.posicao ?? { x: (idx % cols) * PASSO_X + 90, y: Math.floor(idx / cols) * PASSO_Y + 80 });
    });
    return mapa;
  }, [todas, colunas]);

  const posDe = (id: string): Ponto => (movendo?.id === id ? movendo.pos : posicoes.get(id) ?? { x: 0, y: 0 });
  const visiveis = useMemo(() => new Set(ideias.map((i) => i.id)), [ideias]);
  const ligacoesVisiveis = ligacoes.filter((l) => visiveis.has(l.de) && visiveis.has(l.para));
  const ideiaPorId = useMemo(() => new Map(ideias.map((i) => [i.id, i])), [ideias]);

  /** Enquadra todas as ideias visiveis na tela. */
  function enquadrar() {
    const svg = svgRef.current;
    if (!svg || ideias.length === 0) return;
    const { width, height } = svg.getBoundingClientRect();
    const pts = ideias.map((i) => posicoes.get(i.id) ?? { x: 0, y: 0 });
    const minX = Math.min(...pts.map((p) => p.x)) - 90;
    const maxX = Math.max(...pts.map((p) => p.x)) + 90;
    // Folga em cima (botoes do mapa) e embaixo (titulo do no e a barra do celular).
    const minY = Math.min(...pts.map((p) => p.y)) - (comBarra ? 190 : 110);
    const maxY = Math.max(...pts.map((p) => p.y)) + 130;
    const k = limitar(Math.min(width / (maxX - minX), height / (maxY - minY)), K_MIN, 1.2);
    setVista({ k, x: (width - (maxX + minX) * k) / 2, y: (height - (maxY + minY) * k) / 2 });
  }
  // Enquadra uma vez, quando as ideias chegam.
  const enquadrou = useRef(false);
  useEffect(() => {
    if (enquadrou.current || ideias.length === 0 || colunas === null) return;
    enquadrou.current = true;
    enquadrar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ideias.length, colunas]);

  function zoomEm(fator: number, centro?: Ponto) {
    const svg = svgRef.current;
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const c = centro ?? { x: r.width / 2, y: r.height / 2 };
    setVista((v) => {
      const k = limitar(v.k * fator, K_MIN, K_MAX);
      const f = k / v.k;
      return { k, x: c.x - (c.x - v.x) * f, y: c.y - (c.y - v.y) * f };
    });
  }

  // Roda do mouse: zoom no ponto do cursor. Ouvinte nativo (nao passivo) para
  // poder impedir a pagina de rolar junto.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const aoRolar = (e: WheelEvent) => {
      e.preventDefault();
      const r = svg.getBoundingClientRect();
      zoomEm(e.deltaY < 0 ? 1.12 : 1 / 1.12, { x: e.clientX - r.left, y: e.clientY - r.top });
    };
    svg.addEventListener("wheel", aoRolar, { passive: false });
    return () => svg.removeEventListener("wheel", aoRolar);
  }, []);

  // ----- Gestos (ponteiros): mover o fundo, pinca, arrastar um no -----
  const ponteiros = useRef(new Map<number, Ponto>());
  const gesto = useRef<
    | { tipo: "fundo"; x0: number; y0: number; vista0: Vista; mexeu: boolean }
    | { tipo: "no"; id: string; x0: number; y0: number; pos0: Ponto; mexeu: boolean }
    | { tipo: "pinca"; dist0: number; vista0: Vista; centro: Ponto }
    | null
  >(null);

  function localDe(e: React.PointerEvent): Ponto {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function aoPressionar(e: React.PointerEvent<SVGSVGElement>) {
    const alvo = (e.target as Element).closest("[data-no]");
    svgRef.current?.setPointerCapture(e.pointerId);
    ponteiros.current.set(e.pointerId, localDe(e));
    if (ponteiros.current.size === 2) {
      const [a, b] = [...ponteiros.current.values()];
      gesto.current = {
        tipo: "pinca",
        dist0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        vista0: vistaRef.current,
        centro: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      };
      setMovendo(null);
      return;
    }
    const id = alvo?.getAttribute("data-no");
    if (id) {
      gesto.current = { tipo: "no", id, x0: e.clientX, y0: e.clientY, pos0: posDe(id), mexeu: false };
    } else {
      gesto.current = { tipo: "fundo", x0: e.clientX, y0: e.clientY, vista0: vistaRef.current, mexeu: false };
    }
  }

  function aoMover(e: React.PointerEvent<SVGSVGElement>) {
    if (!ponteiros.current.has(e.pointerId)) return;
    ponteiros.current.set(e.pointerId, localDe(e));
    const g = gesto.current;
    if (!g) return;
    if (g.tipo === "pinca") {
      const [a, b] = [...ponteiros.current.values()];
      if (!a || !b) return;
      const k = limitar((g.vista0.k * Math.hypot(a.x - b.x, a.y - b.y)) / g.dist0, K_MIN, K_MAX);
      const f = k / g.vista0.k;
      setVista({ k, x: g.centro.x - (g.centro.x - g.vista0.x) * f, y: g.centro.y - (g.centro.y - g.vista0.y) * f });
      return;
    }
    const dx = e.clientX - g.x0;
    const dy = e.clientY - g.y0;
    if (!g.mexeu && Math.hypot(dx, dy) < TOQUE_PX) return;
    g.mexeu = true;
    if (g.tipo === "fundo") setVista({ ...g.vista0, x: g.vista0.x + dx, y: g.vista0.y + dy });
    else if (!modoLigar) {
      const k = vistaRef.current.k;
      setMovendo({ id: g.id, pos: { x: g.pos0.x + dx / k, y: g.pos0.y + dy / k } });
    }
  }

  function aoSoltar(e: React.PointerEvent<SVGSVGElement>) {
    ponteiros.current.delete(e.pointerId);
    const g = gesto.current;
    if (g?.tipo === "pinca") {
      if (ponteiros.current.size < 2) gesto.current = null;
      return;
    }
    gesto.current = null;
    if (!g) return;
    if (g.tipo === "no") {
      if (g.mexeu && movendo) {
        // Junto com a arrastada, grava a posicao de quem ainda estava na grade
        // automatica: o mapa congela do jeito que esta na tela.
        const gravar: Record<string, Ponto> = {};
        todas.forEach((i) => {
          const p = posicoes.get(i.id);
          if (!i.posicao && p) gravar[i.id] = p;
        });
        gravar[g.id] = { x: Math.round(movendo.pos.x), y: Math.round(movendo.pos.y) };
        onMover(gravar);
        // A posicao nova ja esta no documento (a tela atualiza na hora).
        setMovendo(null);
      } else if (!g.mexeu) tocarNo(g.id);
    } else if (!g.mexeu) {
      // Toque no vazio: larga a selecao.
      setLigacaoSel(null);
      setOrigem(null);
    }
  }

  function tocarNo(id: string) {
    setLigacaoSel(null);
    if (!modoLigar) {
      onAbrir(id);
      return;
    }
    if (!origem) setOrigem(id);
    else if (origem === id) setOrigem(null);
    else {
      onLigar(origem, id, tipoLigar);
      setOrigem(null);
    }
  }

  const selecionada = ligacaoSel ? ligacoes.find((l) => l.id === ligacaoSel) : undefined;

  return (
    <div className="relative h-full overflow-hidden bg-[radial-gradient(circle,_rgba(135,144,171,0.28)_1px,_transparent_1px)] [background-size:22px_22px]">
      <svg
        ref={svgRef}
        className={`h-full w-full touch-none select-none ${modoLigar ? "cursor-crosshair" : "cursor-grab active:cursor-grabbing"}`}
        onPointerDown={aoPressionar}
        onPointerMove={aoMover}
        onPointerUp={aoSoltar}
        onPointerCancel={aoSoltar}
        role="application"
        aria-label="Mapa das ideias e das ligações entre elas"
      >
        <defs>
          {TIPOS_LIGACAO.filter((t) => ESTILO_LIGACAO[t].seta).map((t) => (
            <marker key={t} id={`seta-${t}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill={ESTILO_LIGACAO[t].cor} />
            </marker>
          ))}
        </defs>
        <g transform={`translate(${vista.x} ${vista.y}) scale(${vista.k})`}>
          {ligacoesVisiveis.map((l) => {
            const a = posDe(l.de);
            const b = posDe(l.para);
            const de = ideiaPorId.get(l.de);
            const para = ideiaPorId.get(l.para);
            if (!de || !para) return null;
            // A linha para na borda dos nos (para a seta nao sumir atras do circulo).
            const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
            const ux = (b.x - a.x) / dist;
            const uy = (b.y - a.y) / dist;
            const x1 = a.x + ux * raio(de);
            const y1 = a.y + uy * raio(de);
            const x2 = b.x - ux * (raio(para) + 3);
            const y2 = b.y - uy * (raio(para) + 3);
            const est = ESTILO_LIGACAO[l.tipo];
            const sel = l.id === ligacaoSel;
            return (
              <g key={l.id}>
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={est.cor}
                  strokeWidth={sel ? 4 : 2.5}
                  strokeDasharray={est.traco}
                  strokeLinecap="round"
                  markerEnd={est.seta ? `url(#seta-${l.tipo})` : undefined}
                  opacity={sel ? 1 : 0.8}
                />
                {/* Area de toque larga e invisivel por cima da linha fina */}
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke="transparent"
                  strokeWidth={22}
                  className="cursor-pointer"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    setOrigem(null);
                    setLigacaoSel(sel ? null : l.id);
                  }}
                >
                  <title>{`${de.titulo} · ${ROTULO_LIGACAO[l.tipo].toLowerCase()} · ${para.titulo}${l.nota ? ` (${l.nota})` : ""}`}</title>
                </line>
              </g>
            );
          })}
          {ideias.map((i) => {
            const p = posDe(i.id);
            const r = raio(i);
            const m = marcaDe(i.marca);
            const apagada = i.status === "descartada";
            const ehOrigem = origem === i.id;
            return (
              <g key={i.id} data-no={i.id} transform={`translate(${p.x} ${p.y})`} opacity={apagada ? 0.4 : 1} className="cursor-pointer" {...previaDaIdeia(i)}>
                {ehOrigem && <circle r={r + 8} fill="none" stroke="#FA611E" strokeWidth={3} strokeDasharray="5 5" />}
                <circle r={r} fill={m.cor} stroke="#ffffff" strokeWidth={3} style={{ filter: "drop-shadow(0 2px 4px rgba(0,41,82,0.25))" }} />
                {i.status === "aprovada" || i.status === "virou_card" ? (
                  <path d="M-6,0 L-2,5 L7,-5" fill="none" stroke="#fff" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" />
                ) : (
                  <text textAnchor="middle" dy="0.35em" fontSize={13} fontWeight={700} fill="#fff" style={{ pointerEvents: "none" }}>
                    {i.notas.forca}
                  </text>
                )}
                <text textAnchor="middle" y={r + 16} fontSize={12} fontWeight={600} fill="#1E2026" style={{ pointerEvents: "none" }}>
                  {linhasDoTitulo(i.titulo).map((linha, n) => (
                    <tspan key={n} x={0} dy={n === 0 ? 0 : 14}>
                      {linha}
                    </tspan>
                  ))}
                </text>
              </g>
            );
          })}
        </g>
      </svg>

      {ideias.length === 0 && (
        <p className="pointer-events-none absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-marca-cinza">
          Nenhuma ideia com esses filtros.
        </p>
      )}

      {/* Barra do mapa: ligar e zoom */}
      <div className={`absolute left-3 flex flex-wrap items-center gap-2 ${comBarra ? "top-[76px]" : "top-3"}`}>
        <button
          type="button"
          onClick={() => {
            setModoLigar((m) => !m);
            setOrigem(null);
            setLigacaoSel(null);
          }}
          aria-pressed={modoLigar}
          className={`pressionavel flex min-h-[40px] items-center gap-1.5 rounded-marca px-3 text-sm font-semibold shadow-card transition-colors ${
            modoLigar ? "bg-marca-laranja text-white" : "bg-white text-marca-azulEscuro hover:bg-marca-branco"
          }`}
        >
          <Link2 size={16} aria-hidden /> {modoLigar ? "Ligando" : "Ligar"}
        </button>
        {modoLigar && (
          <div className="w-40">
            <SeletorOpcao
              value={tipoLigar}
              onChange={(v) => setTipoLigar(v as TipoLigacao)}
              opcoes={TIPOS_LIGACAO.map((t) => ({ valor: t, rotulo: ROTULO_LIGACAO[t] }))}
            />
          </div>
        )}
      </div>
      <div className={`absolute right-3 flex flex-col overflow-hidden rounded-marca bg-white shadow-card ${comBarra ? "top-[76px]" : "top-3"}`}>
        <button type="button" onClick={() => zoomEm(1.25)} aria-label="Aproximar" className="p-2.5 text-marca-azulEscuro transition hover:bg-marca-branco">
          <Plus size={18} aria-hidden />
        </button>
        <button type="button" onClick={() => zoomEm(0.8)} aria-label="Afastar" className="border-y border-marca-cinza/20 p-2.5 text-marca-azulEscuro transition hover:bg-marca-branco">
          <Minus size={18} aria-hidden />
        </button>
        <button type="button" onClick={enquadrar} aria-label="Enquadrar tudo" className="p-2.5 text-marca-azulEscuro transition hover:bg-marca-branco">
          <Maximize size={18} aria-hidden />
        </button>
      </div>

      {/* Faixa de baixo: instrucao do modo ligar, ou a ligacao selecionada */}
      {(modoLigar || selecionada) && (
        <div className="absolute inset-x-3 bottom-24 flex justify-center espacoso:bottom-4">
          <div className="flex max-w-full flex-wrap items-center gap-2 rounded-marca bg-marca-azulEscuro px-3 py-2 text-sm text-white shadow-modal">
            {selecionada ? (
              <>
                <span className="min-w-0 max-w-[60vw] truncate espacoso:max-w-md">
                  {ideiaPorId.get(selecionada.de)?.titulo} → {ideiaPorId.get(selecionada.para)?.titulo}
                </span>
                <div className="w-40 text-marca-preto">
                  <SeletorOpcao
                    value={selecionada.tipo}
                    onChange={(v) => onLigar(selecionada.de, selecionada.para, v as TipoLigacao)}
                    opcoes={TIPOS_LIGACAO.map((t) => ({ valor: t, rotulo: ROTULO_LIGACAO[t] }))}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onDesligar(selecionada.de, selecionada.para);
                    setLigacaoSel(null);
                  }}
                  className="flex min-h-[36px] items-center gap-1 rounded-marca bg-white/10 px-2.5 text-xs font-semibold transition hover:bg-marca-vermelho"
                >
                  <Trash2 size={14} aria-hidden /> Remover
                </button>
                <button type="button" onClick={() => setLigacaoSel(null)} aria-label="Fechar" className="rounded-marca p-1.5 transition hover:bg-white/10">
                  <X size={16} aria-hidden />
                </button>
              </>
            ) : (
              <span>{origem ? "Agora toque na ideia que se liga a ela." : "Toque na primeira ideia."}</span>
            )}
          </div>
        </div>
      )}

      {/* Legenda das linhas */}
      <div className="pointer-events-none absolute bottom-3 right-3 hidden gap-3 rounded-marca bg-white/90 px-3 py-1.5 text-[11px] font-semibold text-marca-cinza shadow-card espacoso:flex">
        {TIPOS_LIGACAO.map((t) => (
          <span key={t} className="inline-flex items-center gap-1.5">
            <svg width="22" height="6" aria-hidden>
              <line x1="1" y1="3" x2="21" y2="3" stroke={ESTILO_LIGACAO[t].cor} strokeWidth="2.5" strokeDasharray={ESTILO_LIGACAO[t].traco} strokeLinecap="round" />
            </svg>
            {ROTULO_LIGACAO[t]}
          </span>
        ))}
      </div>
    </div>
  );
}
