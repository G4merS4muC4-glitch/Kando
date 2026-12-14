"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { CalendarClock } from "lucide-react";
import { ROTULO_FORMATO, ROTULO_PILAR } from "@/lib/ideias";
import type { Ideia } from "@/lib/types";
import { Estrelas, SeloIA, SeloStatus, resumoJanela, useMarcaDaIdeia } from "./comuns";

/**
 * Previa da ideia ao passar o mouse: um bloco flutuante, com letra grande, para
 * ler o que a ideia e sem precisar abrir o painel. Um unico bloco na tela
 * (<PreviaIdeia /> fica na pagina); cada cartao, linha ou no do mapa so avisa
 * "o mouse esta em mim" pelos manipuladores de `previaDaIdeia`.
 */

interface Alvo {
  ideia: Ideia;
  rect: { left: number; right: number; top: number; bottom: number };
}

const ESPERA_MS = 220; // o mouse so de passagem nao abre nada
const LARGURA = 440;
const FOLGA = 14;

let alvo: Alvo | null = null;
let espera: number | undefined;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());
const assinar = (f: () => void) => {
  ouvintes.add(f);
  return () => {
    ouvintes.delete(f);
  };
};

export function esconderPrevia() {
  window.clearTimeout(espera);
  if (alvo) {
    alvo = null;
    avisar();
  }
}

function mostrarPrevia(ideia: Ideia, el: Element) {
  window.clearTimeout(espera);
  // So com mouse de verdade: no toque, "passar por cima" nao existe.
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  espera = window.setTimeout(() => {
    if (!el.isConnected) return;
    const r = el.getBoundingClientRect();
    alvo = { ideia, rect: { left: r.left, right: r.right, top: r.top, bottom: r.bottom } };
    avisar();
  }, ESPERA_MS);
}

/** Manipuladores para por no elemento que representa a ideia. */
export function previaDaIdeia(ideia: Ideia) {
  return {
    onMouseEnter: (e: MouseEvent<Element>) => {
      if (e.buttons === 0) mostrarPrevia(ideia, e.currentTarget);
    },
    onMouseLeave: esconderPrevia,
  };
}

export default function PreviaIdeia() {
  const atual = useSyncExternalStore(
    assinar,
    () => alvo,
    () => null
  );
  const marcaDe = useMarcaDaIdeia();
  const caixa = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  // Qualquer clique, rolagem ou tecla fecha (inclusive o comeco de um arraste).
  useEffect(() => {
    const opcoes = { capture: true, passive: true } as const;
    const eventos = ["pointerdown", "wheel", "scroll", "keydown"] as const;
    eventos.forEach((ev) => window.addEventListener(ev, esconderPrevia, opcoes));
    return () => {
      eventos.forEach((ev) => window.removeEventListener(ev, esconderPrevia, opcoes));
      esconderPrevia();
    };
  }, []);

  // Fica ao lado do alvo (direita; se nao couber, esquerda; senao embaixo ou em cima).
  useLayoutEffect(() => {
    if (!atual || !caixa.current) {
      setPos(null);
      return;
    }
    const { rect } = atual;
    const w = caixa.current.offsetWidth;
    const h = caixa.current.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const prender = (v: number, max: number) => Math.max(FOLGA, Math.min(v, max - FOLGA));
    let x: number;
    let y: number;
    if (rect.right + FOLGA + w <= vw - FOLGA) {
      x = rect.right + FOLGA;
      y = prender(rect.top, vh - h);
    } else if (rect.left - FOLGA - w >= FOLGA) {
      x = rect.left - FOLGA - w;
      y = prender(rect.top, vh - h);
    } else {
      x = prender(rect.left, vw - w);
      y = rect.bottom + FOLGA + h <= vh - FOLGA ? rect.bottom + FOLGA : Math.max(FOLGA, rect.top - FOLGA - h);
    }
    setPos({ x, y });
  }, [atual]);

  if (!atual) return null;
  const { ideia } = atual;
  const marca = marcaDe(ideia.marca);
  const janela = resumoJanela(ideia);
  const detalhes = [
    ...ideia.formatos.map((f) => ROTULO_FORMATO[f] ?? f),
    ideia.tema,
    ideia.pilar ? ROTULO_PILAR[ideia.pilar] : "",
  ].filter(Boolean);

  return createPortal(
    <div
      ref={caixa}
      role="tooltip"
      className="pointer-events-none fixed z-[58] overflow-hidden rounded-marca border border-marca-cinza/25 bg-white shadow-modal transition-opacity duration-150"
      style={{
        left: pos?.x ?? 0,
        top: pos?.y ?? 0,
        width: `min(${LARGURA}px, calc(100vw - ${FOLGA * 2}px))`,
        opacity: pos ? 1 : 0,
      }}
    >
      <div className="p-5">
        <div className="mb-2.5 flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wide">
          <span style={{ color: marca.cor }}>{marca.nome}</span>
          <SeloStatus status={ideia.status} />
          {ideia.origem === "ia" && <SeloIA />}
        </div>
        <p className="text-2xl font-bold leading-tight text-marca-azulEscuro">{ideia.titulo || "Sem título"}</p>
        {ideia.resumo ? (
          <p className="mt-3 whitespace-pre-line text-lg leading-snug text-marca-preto">{ideia.resumo}</p>
        ) : (
          <p className="mt-3 text-base text-marca-cinza">Ainda sem resumo.</p>
        )}
        {ideia.testeSeguidor && (
          <p className="mt-3 border-l-4 border-marca-laranja/60 pl-3 text-base leading-snug text-marca-preto">
            <span className="block text-xs font-bold uppercase tracking-wide text-marca-laranja">O que o seguidor ganha</span>
            {ideia.testeSeguidor}
          </p>
        )}
        {ideia.status === "descartada" && ideia.motivoDescarte && (
          <p className="mt-3 text-base text-marca-vermelho">Descartada: {ideia.motivoDescarte}</p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm font-semibold text-marca-cinza">
          <span className="inline-flex items-center gap-1.5">
            Força <Estrelas valor={ideia.notas.forca} tamanho={16} rotulo="Força" />
          </span>
          {janela && (
            <span
              className={`inline-flex items-center gap-1.5 ${
                janela.alerta === "vencida" ? "text-marca-vermelho" : janela.alerta === "perto" ? "text-marca-laranja" : ""
              }`}
            >
              <CalendarClock size={15} aria-hidden /> {janela.texto}
            </span>
          )}
          {detalhes.length > 0 && <span>{detalhes.join(" · ")}</span>}
        </div>
      </div>
    </div>,
    document.body
  );
}
