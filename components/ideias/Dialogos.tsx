"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, Ban, X } from "lucide-react";
import { useBoard } from "@/lib/store";
import { campanhaArquivada } from "@/lib/config";
import { campanhaPadraoDaIdeia, dataSugerida, ROTULO_FORMATO } from "@/lib/ideias";
import type { Ideia, TipoConteudo } from "@/lib/types";
import { formatarData } from "@/lib/util";
import SeletorOpcao from "@/components/SeletorOpcao";
import { CLASSE_CAMPO, Rotulo } from "./comuns";

/** Caixa de dialogo pequena, centrada (no celular encosta embaixo, perto do polegar). */
function Dialogo({ titulo, onFechar, children }: { titulo: string; onFechar: () => void; children: ReactNode }) {
  const [montado, setMontado] = useState(false);
  useEffect(() => {
    setMontado(true);
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") onFechar();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [onFechar]);
  if (!montado) return null;
  return createPortal(
    <div className="fixed inset-0 z-[75] flex items-end justify-center espacoso:items-center" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="absolute inset-0 animate-fadeIn bg-marca-preto/45 backdrop-blur-[2px]" onClick={onFechar} aria-hidden />
      <div className="relative w-full max-w-md animate-subirSheet rounded-t-[1.5rem] bg-white p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-modal espacoso:rounded-marca espacoso:pb-5">
        <div className="mb-3 flex items-start justify-between gap-3">
          <h2 className="text-base font-bold leading-snug text-marca-azulEscuro">{titulo}</h2>
          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar"
            className="-mr-1 -mt-1 rounded-marca p-1.5 text-marca-cinza transition hover:bg-marca-branco hover:text-marca-preto"
          >
            <X size={18} aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body
  );
}

/** Pede o motivo do descarte em 1 linha (obrigatorio: vira veto para a IA). */
export function DialogoDescartar({
  ideia,
  onConfirmar,
  onFechar,
}: {
  ideia: Ideia;
  onConfirmar: (motivo: string) => void;
  onFechar: () => void;
}) {
  const [motivo, setMotivo] = useState("");
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    campo.current?.focus();
  }, []);
  const ok = motivo.trim().length > 0;
  return (
    <Dialogo titulo="Descartar ideia" onFechar={onFechar}>
      <p className="mb-3 text-sm text-marca-preto">{ideia.titulo}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onConfirmar(motivo.trim());
        }}
      >
        <label className="block">
          <Rotulo dica="vira veto: a IA não repropõe">Motivo</Rotulo>
          <input
            ref={campo}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ex.: já fizemos em março; foge do público"
            className={CLASSE_CAMPO}
            maxLength={200}
          />
        </label>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onFechar}
            className="pressionavel min-h-[44px] flex-1 rounded-marca border border-marca-cinza/40 px-4 text-sm font-semibold text-marca-preto transition hover:bg-marca-branco"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!ok}
            className="pressionavel flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-marca bg-marca-vermelho px-4 text-sm font-bold text-white transition hover:brightness-95 disabled:opacity-40"
          >
            <Ban size={16} aria-hidden /> Descartar
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

/** Escolhe a campanha e a etapa do card que nasce da ideia (padrao: a geral da marca, etapa inicial). */
export function DialogoVirarCard({
  ideia,
  onConfirmar,
  onFechar,
}: {
  ideia: Ideia;
  onConfirmar: (destino: { campanhaId: string; etapa: string; tipo: TipoConteudo }) => void;
  onFechar: () => void;
}) {
  const { campanhas, etapas, etapaInicial, etapaPostado, marcaPorId } = useBoard();
  const ativas = useMemo(() => campanhas.filter((c) => !campanhaArquivada(c.status)), [campanhas]);
  const [campanhaId, setCampanhaId] = useState(() => campanhaPadraoDaIdeia({ campanhas }, ideia)?.id ?? "");
  const [etapa, setEtapa] = useState(etapaInicial.id);
  const [tipo, setTipo] = useState<TipoConteudo>(ideia.formatos[0] ?? "post");
  const data = dataSugerida(ideia);
  const formatos: TipoConteudo[] = ideia.formatos.length > 0 ? ideia.formatos : ["post", "reels", "carrossel", "stories"];

  return (
    <Dialogo titulo="Virar card" onFechar={onFechar}>
      <p className="mb-3 text-sm text-marca-preto">{ideia.titulo}</p>
      {ativas.length === 0 ? (
        <p className="rounded-marca bg-marca-branco p-3 text-sm text-marca-cinza">
          Não há campanha ativa para receber o card. Crie uma campanha primeiro.
        </p>
      ) : (
        <div className="space-y-3">
          <div>
            <Rotulo>Campanha</Rotulo>
            <SeletorOpcao
              value={campanhaId}
              onChange={setCampanhaId}
              opcoes={ativas.map((c) => ({ valor: c.id, rotulo: `${c.nome} · ${marcaPorId(c.marca).nome}` }))}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Rotulo>Etapa</Rotulo>
              <SeletorOpcao
                value={etapa}
                onChange={setEtapa}
                opcoes={etapas.filter((e) => e.id !== etapaPostado.id).map((e) => ({ valor: e.id, rotulo: e.titulo }))}
              />
            </div>
            <div>
              <Rotulo>Tipo</Rotulo>
              <SeletorOpcao
                value={tipo}
                onChange={(v) => setTipo(v as TipoConteudo)}
                opcoes={formatos.map((f) => ({ valor: f, rotulo: ROTULO_FORMATO[f] ?? f }))}
              />
            </div>
          </div>
          <p className="text-xs text-marca-cinza">
            O card leva o título, o briefing (resumo, teste do seguidor e fontes)
            {data ? ` e a data sugerida ${formatarData(data)}` : ""}.
          </p>
        </div>
      )}
      <div className="mt-4 flex gap-2">
        <button
          type="button"
          onClick={onFechar}
          className="pressionavel min-h-[44px] flex-1 rounded-marca border border-marca-cinza/40 px-4 text-sm font-semibold text-marca-preto transition hover:bg-marca-branco"
        >
          Cancelar
        </button>
        <button
          type="button"
          disabled={!campanhaId}
          onClick={() => onConfirmar({ campanhaId, etapa, tipo })}
          className="pressionavel flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-marca bg-marca-laranja px-4 text-sm font-bold text-white transition hover:brightness-95 disabled:opacity-40"
        >
          Criar card <ArrowRight size={16} aria-hidden />
        </button>
      </div>
    </Dialogo>
  );
}
