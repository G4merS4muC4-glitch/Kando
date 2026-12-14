"use client";

import { useMemo, useState } from "react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { ChevronRight } from "lucide-react";
import { COR_STATUS, ROTULO_STATUS, STATUS_IDEIA } from "@/lib/ideias";
import type { Ideia, StatusIdeia } from "@/lib/types";
import CartaoIdeia from "./CartaoIdeia";

const DESCRICAO: Record<StatusIdeia, string> = {
  nova: "Chegou agora, ninguém olhou",
  em_analise: "Avaliada, esperando decisão",
  aprovada: "Pode virar card",
  virou_card: "Já está no quadro de produção",
  descartada: "Vetadas, com o motivo",
};

/**
 * Quadro de ideias: uma coluna por status, arrastando e soltando para decidir.
 * No celular as colunas ficam lado a lado, uma por vez, deslizando com o dedo
 * (segurar um cartao por um instante pega ele para arrastar). Descartada fica
 * recolhida no fim: e so um alvo de soltar, ate alguem abrir.
 */
export default function QuadroIdeias({
  ideias,
  contagemLigacoes,
  onAbrir,
  onMudarStatus,
}: {
  ideias: Ideia[]; // ja filtradas e na ordem padrao
  contagemLigacoes: Map<string, number>;
  onAbrir: (id: string) => void;
  onMudarStatus: (id: string, status: StatusIdeia) => void;
}) {
  const [arrastandoId, setArrastandoId] = useState<string | null>(null);
  const [descartadasAbertas, setDescartadasAbertas] = useState(false);

  const sensores = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } })
  );

  const porStatus = useMemo(() => {
    const mapa = new Map<StatusIdeia, Ideia[]>(STATUS_IDEIA.map((s) => [s, []]));
    ideias.forEach((i) => mapa.get(i.status)?.push(i));
    return mapa;
  }, [ideias]);

  const arrastada = arrastandoId ? ideias.find((i) => i.id === arrastandoId) ?? null : null;

  function aoSoltar(e: DragEndEvent) {
    setArrastandoId(null);
    const destino = e.over?.id as StatusIdeia | undefined;
    const ideia = ideias.find((i) => i.id === e.active.id);
    if (!destino || !ideia || ideia.status === destino) return;
    onMudarStatus(ideia.id, destino);
  }

  return (
    <DndContext
      sensors={sensores}
      collisionDetection={pointerWithin}
      onDragStart={(e) => setArrastandoId(String(e.active.id))}
      onDragEnd={aoSoltar}
      onDragCancel={() => setArrastandoId(null)}
    >
      <div className="sem-barra flex h-full snap-x snap-mandatory gap-3 overflow-x-auto overflow-y-hidden px-4 pb-3 espacoso:snap-none">
        {STATUS_IDEIA.map((status) => {
          const lista = porStatus.get(status) ?? [];
          const recolhida = status === "descartada" && !descartadasAbertas;
          return (
            <ColunaStatus
              key={status}
              status={status}
              total={lista.length}
              recolhida={recolhida}
              onAlternar={status === "descartada" ? () => setDescartadasAbertas((a) => !a) : undefined}
            >
              {lista.map((ideia) => (
                <CartaoArrastavel
                  key={ideia.id}
                  ideia={ideia}
                  ligacoes={contagemLigacoes.get(ideia.id) ?? 0}
                  onAbrir={onAbrir}
                  escondido={ideia.id === arrastandoId}
                />
              ))}
              {lista.length === 0 && (
                <p className="select-none px-2 py-8 text-center text-xs text-marca-cinza/80">
                  {status === "nova" ? "Nenhuma ideia nova por aqui." : "Arraste uma ideia para cá."}
                </p>
              )}
            </ColunaStatus>
          );
        })}
      </div>
      <DragOverlay dropAnimation={{ duration: 220, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }}>
        {arrastada && (
          <CartaoIdeia
            ideia={arrastada}
            ligacoes={contagemLigacoes.get(arrastada.id) ?? 0}
            className="rotate-2 shadow-cardLift"
          />
        )}
      </DragOverlay>
    </DndContext>
  );
}

function ColunaStatus({
  status,
  total,
  recolhida,
  onAlternar,
  children,
}: {
  status: StatusIdeia;
  total: number;
  recolhida: boolean;
  onAlternar?: () => void;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  const cor = COR_STATUS[status];

  if (recolhida) {
    return (
      <section ref={setNodeRef} aria-label={ROTULO_STATUS[status]} className="flex h-full shrink-0 snap-center">
        <button
          type="button"
          onClick={onAlternar}
          aria-expanded={false}
          className={`flex h-full w-14 flex-col items-center gap-3 rounded-marca border border-dashed py-3 transition-colors ${
            isOver ? "border-marca-laranja bg-marca-laranja/10" : "border-marca-cinza/40 bg-white/60 hover:border-marca-cinza"
          }`}
        >
          <ChevronRight size={16} className="text-marca-cinza" aria-hidden />
          <span className="rounded-marca bg-marca-azulEscuro/10 px-2 py-0.5 text-xs font-semibold text-marca-azulEscuro/70">{total}</span>
          <span className="text-xs font-bold uppercase tracking-wide text-marca-cinza [writing-mode:vertical-rl]">
            {ROTULO_STATUS[status]}
          </span>
        </button>
      </section>
    );
  }

  return (
    <section
      aria-label={ROTULO_STATUS[status]}
      className="flex h-full w-[84vw] max-w-[320px] shrink-0 snap-center flex-col espacoso:w-[290px]"
    >
      <header className="mb-2 px-1">
        <div className="flex items-center gap-2">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: cor }} aria-hidden />
          <h2 className="text-sm font-bold uppercase tracking-wide text-marca-azulEscuro">{ROTULO_STATUS[status]}</h2>
          <span
            className={`rounded-marca px-2 py-0.5 text-xs font-semibold ${
              total > 0 ? "text-white" : "bg-marca-azulEscuro/10 text-marca-azulEscuro/60"
            }`}
            style={total > 0 ? { backgroundColor: cor } : undefined}
          >
            {total}
          </span>
          {onAlternar && (
            <button
              type="button"
              onClick={onAlternar}
              aria-expanded
              className="ml-auto rounded-marca px-2 py-1 text-xs font-semibold text-marca-cinza transition hover:bg-white hover:text-marca-preto"
            >
              Recolher
            </button>
          )}
        </div>
        <p className="mt-0.5 text-xs text-marca-cinza">{DESCRICAO[status]}</p>
      </header>
      <div
        ref={setNodeRef}
        className={`flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain rounded-marca p-1 pb-24 transition-colors espacoso:pb-4 ${
          isOver ? "bg-marca-laranja/10 ring-2 ring-marca-laranja/60" : ""
        }`}
      >
        {children}
      </div>
    </section>
  );
}

function CartaoArrastavel({
  ideia,
  ligacoes,
  onAbrir,
  escondido,
}: {
  ideia: Ideia;
  ligacoes: number;
  onAbrir: (id: string) => void;
  escondido: boolean;
}) {
  const { setNodeRef, attributes, listeners } = useDraggable({ id: ideia.id });
  // role/tabIndex ja vem do cartao; do dnd-kit ficam so os ouvintes de arraste.
  const { role: _role, tabIndex: _tabIndex, ...atributos } = attributes;
  return (
    <CartaoIdeia
      ref={setNodeRef}
      ideia={ideia}
      ligacoes={ligacoes}
      onAbrir={onAbrir}
      arrastavel
      className={escondido ? "opacity-30" : ""}
      {...atributos}
      {...listeners}
    />
  );
}
