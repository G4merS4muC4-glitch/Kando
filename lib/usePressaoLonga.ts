"use client";

import { useEffect, useRef, type MouseEvent, type PointerEvent } from "react";

const TOLERANCIA_PX = 8; // mexeu mais que isso: e rolagem, nao pressao longa

/** O aparelho pediu menos movimento? (entao o card nao afunda nem quica) */
function reduzMovimento(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Pressionar e segurar (toque ou mouse): chama `aoSegurar` depois de `ms` sem
 * mexer o dedo, com uma vibracao curta onde o aparelho suporta. Enquanto segura,
 * o elemento vai afundando (mostra que algo vai acontecer) e, quando dispara, da
 * um quique. O clique que vem logo depois da pressao longa e engolido (para nao
 * abrir o card por baixo), e o menu do navegador (copiar/salvar imagem) nao aparece.
 */
export function usePressaoLonga(aoSegurar: () => void, ms = 420) {
  const timer = useRef<number | null>(null);
  const inicio = useRef<{ x: number; y: number } | null>(null);
  const alvo = useRef<HTMLElement | null>(null);
  const disparou = useRef(false);
  const aoSegurarRef = useRef(aoSegurar);
  aoSegurarRef.current = aoSegurar;

  /** Solta o afundado: volta suave (cancelou) ou com quique (disparou). */
  const soltarVisual = (comQuique: boolean) => {
    const el = alvo.current;
    alvo.current = null;
    if (!el) return;
    if (comQuique && !reduzMovimento()) {
      el.style.transition = "transform 170ms cubic-bezier(0.34, 1.56, 0.64, 1)";
      el.style.transform = "scale(1.02)";
      window.setTimeout(() => {
        el.style.transition = "transform 240ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.transform = "";
      }, 170);
    } else {
      el.style.transition = "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "";
    }
  };

  const cancelar = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    inicio.current = null;
    soltarVisual(false);
  };

  useEffect(() => cancelar, []);

  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      disparou.current = false;
      inicio.current = { x: e.clientX, y: e.clientY };
      // Afunda devagar durante a espera (a "carga" da pressao longa).
      const el = e.currentTarget as HTMLElement;
      alvo.current = el;
      if (!reduzMovimento()) {
        el.style.transition = `transform ${ms}ms cubic-bezier(0.2, 0.8, 0.2, 1)`;
        el.style.transform = "scale(0.955)";
      }
      if (timer.current) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        timer.current = null;
        disparou.current = true;
        inicio.current = null;
        soltarVisual(true);
        navigator.vibrate?.(12);
        aoSegurarRef.current();
      }, ms);
    },
    onPointerMove: (e: PointerEvent) => {
      const i = inicio.current;
      if (i && Math.hypot(e.clientX - i.x, e.clientY - i.y) > TOLERANCIA_PX) cancelar();
    },
    onPointerUp: cancelar,
    onPointerCancel: cancelar,
    onPointerLeave: cancelar,
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
    onClickCapture: (e: MouseEvent) => {
      if (disparou.current) {
        e.preventDefault();
        e.stopPropagation();
        disparou.current = false;
      }
    },
  };
}
