"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import { CHAVES_NOTA, ROTULO_NOTA, ROTULO_PILAR, ROTULO_STATUS, STATUS_IDEIA, diasAteFimDaJanela } from "@/lib/ideias";
import type { Ideia, NotaIdeia, NotasIdeia, StatusIdeia } from "@/lib/types";
import { formatarData } from "@/lib/util";
import SeletorOpcao from "@/components/SeletorOpcao";
import { Estrelas, SeloIA, resumoJanela, useMarcaDaIdeia } from "./comuns";
import { previaDaIdeia } from "./PreviaIdeia";

type Chave = "padrao" | "forca" | "urgencia" | "esforco" | "democratico" | "data" | "janela";

const OPCOES_STATUS = STATUS_IDEIA.map((s) => ({ valor: s, rotulo: ROTULO_STATUS[s] }));

/**
 * Lista das ideias em tabela, ordenavel por forca, urgencia, esforco e data, com
 * o status e as notas editaveis na propria linha. No celular a tabela vira uma
 * pilha de linhas compactas (a tabela larga nao cabe em 390 px).
 */
export default function ListaIdeias({
  ideias,
  onAbrir,
  onMudarStatus,
  onNota,
}: {
  ideias: Ideia[]; // ja filtradas e na ordem padrao
  onAbrir: (id: string) => void;
  onMudarStatus: (id: string, status: StatusIdeia) => void;
  onNota: (id: string, chave: keyof NotasIdeia, nota: NotaIdeia) => void;
}) {
  const [chave, setChave] = useState<Chave>("padrao");
  const [desc, setDesc] = useState(true);
  const marcaDe = useMarcaDaIdeia();

  const ordenadas = useMemo(() => {
    if (chave === "padrao") return ideias;
    const valor = (i: Ideia): number => {
      if (chave === "data") return new Date(i.criadoEm).getTime();
      if (chave === "janela") return diasAteFimDaJanela(i) ?? 1e9;
      return i.notas[chave];
    };
    const sinal = desc ? -1 : 1;
    // A ordem padrao (urgencia, depois forca) desempata: sort estavel sobre ela.
    return [...ideias].sort((a, b) => (valor(a) - valor(b)) * sinal);
  }, [ideias, chave, desc]);

  function ordenarPor(c: Chave) {
    if (c === chave) {
      if (!desc && c !== "janela") setChave("padrao");
      else if (desc && c === "janela") setChave("padrao");
      else setDesc((d) => !d);
      return;
    }
    setChave(c);
    setDesc(c !== "janela"); // janela: a que acaba antes primeiro
  }

  function Cabecalho({ c, children, className = "" }: { c: Chave; children: React.ReactNode; className?: string }) {
    const ativo = chave === c;
    const Icone = !ativo ? ChevronsUpDown : desc ? ArrowDown : ArrowUp;
    return (
      <th scope="col" aria-sort={ativo ? (desc ? "descending" : "ascending") : "none"} className={`px-2 py-2 text-left ${className}`}>
        <button
          type="button"
          onClick={() => ordenarPor(c)}
          className={`inline-flex items-center gap-1 rounded-marca px-1 py-0.5 text-[11px] font-bold uppercase tracking-wide transition hover:text-marca-laranja ${
            ativo ? "text-marca-laranja" : "text-marca-azulEscuro"
          }`}
        >
          {children}
          <Icone size={12} aria-hidden />
        </button>
      </th>
    );
  }

  if (ideias.length === 0) {
    return <p className="px-4 py-16 text-center text-sm text-marca-cinza">Nenhuma ideia com esses filtros.</p>;
  }

  return (
    <div className="h-full overflow-y-auto px-4 pb-28 espacoso:pb-6">
      {/* Celular: ordem e linhas compactas */}
      <div className="espacoso:hidden">
        <div className="sem-barra -mx-4 mb-3 flex gap-1.5 overflow-x-auto px-4">
          {(
            [
              ["padrao", "Padrão"],
              ["forca", "Força"],
              ["urgencia", "Urgência"],
              ["esforco", "Esforço"],
              ["data", "Mais novas"],
            ] as [Chave, string][]
          ).map(([c, rotulo]) => (
            <button
              key={c}
              type="button"
              onClick={() => {
                setChave(c);
                setDesc(true);
              }}
              className={`pressionavel shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                chave === c ? "bg-marca-azulEscuro text-white" : "bg-white text-marca-cinza shadow-card"
              }`}
            >
              {rotulo}
            </button>
          ))}
        </div>
        <ul className="space-y-2">
          {ordenadas.map((i) => {
            const marca = marcaDe(i.marca);
            const janela = resumoJanela(i);
            return (
              <li key={i.id} className="relative overflow-hidden rounded-marca border border-marca-cinza/25 bg-white shadow-card">
                <span className="absolute inset-y-0 left-0 w-1" style={{ backgroundColor: marca.cor }} aria-hidden />
                <button type="button" onClick={() => onAbrir(i.id)} className="block w-full px-3.5 pb-1.5 pt-3 text-left">
                  <span className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide" style={{ color: marca.cor }}>
                    {marca.nome}
                    {i.origem === "ia" && <SeloIA />}
                  </span>
                  <span className="mt-1 block text-sm font-semibold leading-snug text-marca-preto">{i.titulo || "Sem título"}</span>
                  {janela && (
                    <span className={`mt-1 block text-[11px] font-semibold ${janela.alerta === "vencida" ? "text-marca-vermelho" : janela.alerta === "perto" ? "text-marca-laranja" : "text-marca-cinza"}`}>
                      Janela: {janela.texto}
                    </span>
                  )}
                </button>
                <div className="flex items-center justify-between gap-2 px-3.5 pb-2.5">
                  <Estrelas valor={i.notas.forca} onChange={(n) => onNota(i.id, "forca", n)} tamanho={16} rotulo="Força" />
                  <div className="w-36">
                    <SeletorOpcao value={i.status} onChange={(v) => onMudarStatus(i.id, v as StatusIdeia)} opcoes={OPCOES_STATUS} />
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {/* Desktop: tabela */}
      <div className="hidden overflow-x-auto rounded-marca border border-marca-cinza/25 bg-white shadow-card espacoso:block">
        <table className="w-full min-w-[980px] border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-white shadow-[0_1px_0_rgba(135,144,171,0.3)]">
            <tr>
              <th scope="col" className="px-3 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-marca-azulEscuro">
                Ideia
              </th>
              <th scope="col" className="w-40 px-2 py-2 text-left text-[11px] font-bold uppercase tracking-wide text-marca-azulEscuro">
                Status
              </th>
              {CHAVES_NOTA.map((c) => (
                <Cabecalho key={c} c={c}>
                  {ROTULO_NOTA[c]}
                </Cabecalho>
              ))}
              <Cabecalho c="janela">Janela</Cabecalho>
              <Cabecalho c="data">Criada</Cabecalho>
            </tr>
          </thead>
          <tbody>
            {ordenadas.map((i) => {
              const marca = marcaDe(i.marca);
              const janela = resumoJanela(i);
              return (
                <tr key={i.id} className="border-t border-marca-cinza/15 transition-colors hover:bg-marca-branco/60">
                  <td className="max-w-[340px] px-3 py-2">
                    <button type="button" onClick={() => onAbrir(i.id)} className="group flex w-full items-start gap-2.5 text-left" {...previaDaIdeia(i)}>
                      <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: marca.cor }} title={marca.nome} />
                      <span className="min-w-0">
                        <span className="block font-semibold leading-snug text-marca-preto group-hover:text-marca-laranja">
                          {i.titulo || "Sem título"}
                        </span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-marca-cinza">
                          {marca.nome}
                          {i.tema && <span>· {i.tema}</span>}
                          {i.pilar && <span>· {ROTULO_PILAR[i.pilar]}</span>}
                          {i.origem === "ia" && <SeloIA />}
                        </span>
                      </span>
                    </button>
                  </td>
                  <td className="px-2 py-2">
                    <SeletorOpcao value={i.status} onChange={(v) => onMudarStatus(i.id, v as StatusIdeia)} opcoes={OPCOES_STATUS} />
                  </td>
                  {CHAVES_NOTA.map((c) => (
                    <td key={c} className="whitespace-nowrap px-1 py-2">
                      <Estrelas
                        valor={i.notas[c]}
                        onChange={(n) => onNota(i.id, c, n)}
                        tamanho={14}
                        rotulo={ROTULO_NOTA[c]}
                        cor={c === "esforco" ? "#044B8C" : undefined}
                      />
                    </td>
                  ))}
                  <td
                    className={`whitespace-nowrap px-2 py-2 text-xs font-semibold ${
                      janela?.alerta === "vencida" ? "text-marca-vermelho" : janela?.alerta === "perto" ? "text-marca-laranja" : "text-marca-cinza"
                    }`}
                  >
                    {janela?.texto ?? "—"}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-xs text-marca-cinza">{formatarData(i.criadoEm.slice(0, 10))}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="mt-2 hidden text-right text-xs text-marca-cinza espacoso:block">
        {ordenadas.length} ideia(s). Ordem padrão: janela perto do fim, depois força.
      </p>
    </div>
  );
}
