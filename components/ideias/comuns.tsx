"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Star } from "lucide-react";
import { useBoard } from "@/lib/store";
import { COR_STATUS, MARCA_AMBAS, ROTULO_STATUS, diasAteFimDaJanela } from "@/lib/ideias";
import type { Ideia, NotaIdeia, StatusIdeia } from "@/lib/types";
import { formatarData } from "@/lib/util";

/** Cor e nome da marca de uma ideia ("ambas" e "sem marca" tem cor propria). */
export function useMarcaDaIdeia(): (marca: string) => { nome: string; cor: string; corSuave: string } {
  const { marcaPorId } = useBoard();
  return (marca: string) => {
    if (marca === MARCA_AMBAS) return { nome: "Ambas", cor: "#002952", corSuave: "#E6EBF2" };
    if (!marca) return { nome: "Sem marca", cor: "#8790AB", corSuave: "#EEF0F5" };
    const m = marcaPorId(marca);
    return { nome: m.nome, cor: m.cor, corSuave: m.corSuave };
  };
}

export function SeloMarca({ marca }: { marca: string }) {
  const m = useMarcaDaIdeia()(marca);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-marca px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white"
      style={{ backgroundColor: m.cor }}
    >
      {m.nome}
    </span>
  );
}

export function SeloStatus({ status }: { status: StatusIdeia }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
      style={{ backgroundColor: `${COR_STATUS[status]}1A`, color: COR_STATUS[status] }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: COR_STATUS[status] }} aria-hidden />
      {ROTULO_STATUS[status]}
    </span>
  );
}

/** Selo "IA" dos comentarios e das ideias que vieram do MCP. */
export function SeloIA() {
  return (
    <span className="rounded-marca bg-[#6D4FC0] px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-white">
      IA
    </span>
  );
}

/**
 * Nota de 1 a 5 em estrelas. Com `onChange`, vira um controle (toque/clique na
 * estrela; setas no teclado); sem, so mostra.
 */
export function Estrelas({
  valor,
  onChange,
  tamanho = 16,
  rotulo,
  cor = "#FA611E",
}: {
  valor: number;
  onChange?: (n: NotaIdeia) => void;
  tamanho?: number;
  rotulo?: string;
  cor?: string;
}) {
  if (!onChange) {
    return (
      <span className="inline-flex items-center gap-px" role="img" aria-label={`${rotulo ?? "Nota"}: ${valor} de 5`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            size={tamanho}
            aria-hidden
            style={{ color: n <= valor ? cor : "#8790AB55" }}
            fill={n <= valor ? cor : "none"}
            strokeWidth={2}
          />
        ))}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center" role="radiogroup" aria-label={rotulo ?? "Nota"}>
      {([1, 2, 3, 4, 5] as NotaIdeia[]).map((n) => (
        <button
          key={n}
          type="button"
          role="radio"
          aria-checked={n === valor}
          aria-label={`${n} de 5`}
          onClick={(e) => {
            e.stopPropagation();
            onChange(n);
          }}
          className="rounded-marca p-1 outline-none transition-transform duration-150 ease-suave hover:scale-125 focus-visible:ring-2 focus-visible:ring-marca-laranja"
        >
          <Star
            size={tamanho}
            aria-hidden
            style={{ color: n <= valor ? cor : "#8790AB66" }}
            fill={n <= valor ? cor : "none"}
            strokeWidth={2}
          />
        </button>
      ))}
    </span>
  );
}

/** Texto curto da janela da ideia e se ela esta apertada (perto do fim ou vencida). */
export function resumoJanela(ideia: Ideia): { texto: string; alerta: "vencida" | "perto" | null } | null {
  const j = ideia.janela;
  if (!j?.de && !j?.ate) return null;
  const dias = diasAteFimDaJanela(ideia);
  const curta = (iso?: string) => (iso ? formatarData(iso).slice(0, 5) : "…");
  const texto = j.de && j.ate ? `${curta(j.de)} a ${curta(j.ate)}` : j.ate ? `até ${curta(j.ate)}` : `a partir de ${curta(j.de)}`;
  if (dias === null) return { texto, alerta: null };
  if (dias < 0) return { texto: `${texto} · passou`, alerta: "vencida" };
  if (dias <= 7) return { texto: `${texto} · ${dias === 0 ? "acaba hoje" : `faltam ${dias}d`}`, alerta: "perto" };
  return { texto, alerta: null };
}

export const CLASSE_CAMPO =
  "w-full rounded-marca border border-marca-cinza/40 bg-white px-3 py-2 text-sm text-marca-preto outline-none transition-[border-color,box-shadow] duration-200 ease-suave placeholder:text-marca-cinza/70 hover:border-marca-laranja/70 focus-visible:border-marca-laranja focus-visible:ring-2 focus-visible:ring-marca-laranja/40";

/**
 * Campo de texto que edita um rascunho local e so grava ao sair do campo (ou no
 * Enter, quando e de uma linha). Enquanto a pessoa digita, uma mudanca que chega
 * de fora (a IA, outro aparelho) nao troca o texto debaixo do cursor.
 */
export function CampoTexto({
  valor,
  onGravar,
  linhas,
  placeholder,
  className = "",
  ariaLabel,
  tipo = "text",
  lista,
  autoFoco,
}: {
  valor: string;
  onGravar: (v: string) => void;
  linhas?: number; // com linhas, vira textarea
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  tipo?: "text" | "url";
  lista?: string; // id de um <datalist>
  autoFoco?: boolean;
}) {
  const [rascunho, setRascunho] = useState(valor);
  const focado = useRef(false);
  useEffect(() => {
    if (!focado.current) setRascunho(valor);
  }, [valor]);

  const gravar = () => {
    focado.current = false;
    if (rascunho !== valor) onGravar(rascunho);
  };
  const comuns = {
    value: rascunho,
    placeholder,
    "aria-label": ariaLabel,
    autoFocus: autoFoco,
    className: `${CLASSE_CAMPO} ${className}`,
    onFocus: () => {
      focado.current = true;
    },
    onBlur: gravar,
  };
  if (linhas) {
    return <textarea {...comuns} rows={linhas} onChange={(e) => setRascunho(e.target.value)} />;
  }
  return (
    <input
      {...comuns}
      type={tipo}
      list={lista}
      onChange={(e) => setRascunho(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export function Rotulo({ children, dica }: { children: ReactNode; dica?: string }) {
  return (
    <span className="mb-1.5 flex items-baseline justify-between gap-2">
      <span className="text-xs font-semibold uppercase tracking-wide text-marca-azulEscuro">{children}</span>
      {dica && <span className="text-[11px] text-marca-cinza">{dica}</span>}
    </span>
  );
}
