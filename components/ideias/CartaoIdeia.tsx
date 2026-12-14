"use client";

import { forwardRef, type HTMLAttributes } from "react";
import { CalendarClock, Link2, MessageSquare, SquareKanban } from "lucide-react";
import { ROTULO_FORMATO, ROTULO_PILAR } from "@/lib/ideias";
import type { Ideia } from "@/lib/types";
import { Estrelas, SeloIA, resumoJanela, useMarcaDaIdeia } from "./comuns";
import { previaDaIdeia } from "./PreviaIdeia";

interface Props extends Omit<HTMLAttributes<HTMLDivElement>, "onClick"> {
  ideia: Ideia;
  ligacoes?: number;
  onAbrir?: (id: string) => void;
  arrastavel?: boolean;
}

/** Cartao de uma ideia no quadro: faixa da marca, gancho, forca, janela e sinais. */
const CartaoIdeia = forwardRef<HTMLDivElement, Props>(function CartaoIdeia(
  { ideia, ligacoes = 0, onAbrir, arrastavel = false, className = "", ...rest },
  ref
) {
  const marca = useMarcaDaIdeia()(ideia.marca);
  const janela = resumoJanela(ideia);
  const descartada = ideia.status === "descartada";
  return (
    <div
      ref={ref}
      role="button"
      tabIndex={0}
      onClick={() => onAbrir?.(ideia.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onAbrir?.(ideia.id);
        }
      }}
      className={`group relative shrink-0 select-none overflow-hidden rounded-marca border border-marca-cinza/25 bg-white p-3 pl-3.5 text-left shadow-card outline-none transition-[transform,box-shadow] duration-200 ease-suave hover:-translate-y-0.5 hover:shadow-cardHover focus-visible:ring-2 focus-visible:ring-marca-laranja ${
        arrastavel ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"
      } ${descartada ? "opacity-70" : ""} ${className}`}
      {...previaDaIdeia(ideia)}
      {...rest}
    >
      <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: marca.cor }} aria-hidden />
      <div className="mb-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[10px] font-bold uppercase tracking-wide">
        <span style={{ color: marca.cor }}>{marca.nome}</span>
        {ideia.formatos.slice(0, 2).map((f) => (
          <span key={f} className="text-marca-cinza">
            {ROTULO_FORMATO[f] ?? f}
          </span>
        ))}
        {ideia.origem === "ia" && <SeloIA />}
      </div>
      <p className={`text-sm font-semibold leading-snug text-marca-preto ${descartada ? "line-through decoration-marca-cinza/60" : ""}`}>
        {ideia.titulo || "Sem título"}
      </p>
      {descartada && ideia.motivoDescarte && (
        <p className="mt-1 text-xs text-marca-cinza">Motivo: {ideia.motivoDescarte}</p>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-marca-cinza">
        <Estrelas valor={ideia.notas.forca} tamanho={12} rotulo="Força" />
        {(ideia.tema || ideia.pilar) && (
          <span className="truncate">{[ideia.tema, ideia.pilar ? ROTULO_PILAR[ideia.pilar] : ""].filter(Boolean).join(" · ")}</span>
        )}
      </div>
      {(janela || ligacoes > 0 || ideia.comentarios.length > 0 || ideia.cardId) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-marca-cinza">
          {janela && (
            <span
              className={`inline-flex items-center gap-1 ${
                janela.alerta === "vencida" ? "text-marca-vermelho" : janela.alerta === "perto" ? "text-marca-laranja" : ""
              }`}
            >
              <CalendarClock size={12} aria-hidden /> {janela.texto}
            </span>
          )}
          {ligacoes > 0 && (
            <span className="inline-flex items-center gap-1" title="Ligações com outras ideias">
              <Link2 size={12} aria-hidden /> {ligacoes}
            </span>
          )}
          {ideia.comentarios.length > 0 && (
            <span className="inline-flex items-center gap-1" title="Comentários">
              <MessageSquare size={12} aria-hidden /> {ideia.comentarios.length}
            </span>
          )}
          {ideia.cardId && (
            <span className="inline-flex items-center gap-1 text-marca-azulClaro" title="Já virou card">
              <SquareKanban size={12} aria-hidden /> card
            </span>
          )}
        </div>
      )}
    </div>
  );
});

export default CartaoIdeia;
