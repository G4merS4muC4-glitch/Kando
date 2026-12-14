"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Columns3, Lightbulb, Plus, Rows3, Search, Waypoints, Zap, type LucideIcon } from "lucide-react";
import { useBoard } from "@/lib/store";
import { useIdeias } from "@/lib/ideiasProvider";
import {
  MARCA_AMBAS,
  PILARES,
  ROTULO_PILAR,
  ROTULO_STATUS,
  STATUS_IDEIA,
  cardExistenteDaIdeia,
  filtrarIdeias,
  ordenarIdeias,
  type FiltroIdeias,
} from "@/lib/ideias";
import type { PilarIdeia, StatusIdeia } from "@/lib/types";
import { useEhCelular } from "@/lib/useEhCelular";
import SeletorOpcao from "@/components/SeletorOpcao";
import QuadroIdeias from "./QuadroIdeias";
import ListaIdeias from "./ListaIdeias";
import MapaIdeias from "./MapaIdeias";
import RevisaoRapida from "./RevisaoRapida";
import PainelIdeia from "./PainelIdeia";
import { DialogoDescartar, DialogoVirarCard } from "./Dialogos";

type Visao = "quadro" | "lista" | "mapa" | "revisao";

const VISOES: { id: Visao; rotulo: string; icone: LucideIcon }[] = [
  { id: "quadro", rotulo: "Quadro", icone: Columns3 },
  { id: "lista", rotulo: "Lista", icone: Rows3 },
  { id: "mapa", rotulo: "Mapa", icone: Waypoints },
  { id: "revisao", rotulo: "Revisão", icone: Zap },
];

const CHAVE_VISAO = "kando:ideias-visao";

/**
 * Mapa de Ideias: o banco de ideias de conteudo. A IA mapeia, nota e critica
 * (pelo MCP); aqui a pessoa aprova ou descarta e transforma a aprovada em card.
 * Quatro visoes sobre as mesmas ideias e os mesmos filtros: Quadro, Lista, Mapa
 * e Revisao rapida (a do celular).
 */
export default function PaginaIdeias() {
  const { marcas, cards } = useBoard();
  const { ideias, ligacoes, temas, pronto, erroCarregar, erroSalvar, ideiaPorId, criarIdeia, atualizarIdeia, definirStatus, comentar, ligar, desligar, virarCard } =
    useIdeias();
  const celular = useEhCelular();

  const [visao, setVisao] = useState<Visao | null>(null);
  const [filtro, setFiltro] = useState<FiltroIdeias>({ marca: "todas", status: "todos", tema: "todos", pilar: "todos", busca: "" });
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [novaId, setNovaId] = useState<string | null>(null);
  const [descartandoId, setDescartandoId] = useState<string | null>(null);
  const [virandoId, setVirandoId] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  // Visao inicial: a do link (?visao=), a ultima usada neste aparelho, ou a
  // revisao rapida no celular e o quadro no computador. `?ideia=<id>` abre o painel.
  useEffect(() => {
    if (celular === null || visao !== null) return;
    const params = new URLSearchParams(window.location.search);
    const pedida = params.get("visao") as Visao | null;
    const salva = window.localStorage.getItem(CHAVE_VISAO) as Visao | null;
    const valida = (v: Visao | null) => (v && VISOES.some((x) => x.id === v) ? v : null);
    setVisao(valida(pedida) ?? valida(salva) ?? (celular ? "revisao" : "quadro"));
    const ideia = params.get("ideia");
    if (ideia) setAbertaId(ideia);
  }, [celular, visao]);

  function trocarVisao(v: Visao) {
    setVisao(v);
    try {
      window.localStorage.setItem(CHAVE_VISAO, v);
    } catch {
      // sem localStorage: a escolha so nao fica guardada
    }
  }

  useEffect(() => {
    if (!aviso) return;
    const t = window.setTimeout(() => setAviso(null), 5000);
    return () => window.clearTimeout(t);
  }, [aviso]);

  const filtradas = useMemo(() => ordenarIdeias(filtrarIdeias(ideias, filtro)), [ideias, filtro]);

  const contagemLigacoes = useMemo(() => {
    const m = new Map<string, number>();
    ligacoes.forEach((l) => {
      m.set(l.de, (m.get(l.de) ?? 0) + 1);
      m.set(l.para, (m.get(l.para) ?? 0) + 1);
    });
    return m;
  }, [ligacoes]);

  const esperando = useMemo(() => ideias.filter((i) => i.status === "nova" || i.status === "em_analise").length, [ideias]);

  /** Mudanca de status vinda de qualquer visao: descartar pede motivo; virar card abre a escolha da campanha. */
  const mudarStatus = useCallback(
    (id: string, status: StatusIdeia) => {
      const ideia = ideiaPorId(id);
      if (!ideia || ideia.status === status) return;
      if (status === "descartada") {
        setDescartandoId(id);
        return;
      }
      if (status === "virou_card") {
        // Ja tem card (voltou de outra coluna): so retoma o vinculo, sem perguntar nem duplicar.
        const card = cardExistenteDaIdeia({ cards }, ideia);
        if (card) virarCard(id, { campanhaId: card.campanhaId, etapa: card.etapa });
        else setVirandoId(id);
        return;
      }
      const erro = definirStatus(id, status);
      if (erro) setAviso(erro);
    },
    [ideiaPorId, cards, virarCard, definirStatus]
  );

  function novaIdeiaAgora() {
    const marca = filtro.marca && filtro.marca !== "todas" ? filtro.marca : marcas.length === 1 ? marcas[0].id : "";
    const nova = criarIdeia({ titulo: "Nova ideia", marca });
    if (!nova) return;
    setNovaId(nova.id);
    setAbertaId(nova.id);
  }

  const fecharPainel = useCallback(() => {
    setAbertaId(null);
    setNovaId(null);
  }, []);

  const aberta = abertaId ? ideiaPorId(abertaId) : undefined;
  const descartando = descartandoId ? ideiaPorId(descartandoId) : undefined;
  const virando = virandoId ? ideiaPorId(virandoId) : undefined;

  const opcoesMarca = [
    { valor: "todas", rotulo: "Todas as marcas" },
    ...marcas.map((m) => ({ valor: m.id, rotulo: m.nome })),
    { valor: MARCA_AMBAS, rotulo: "Só as de ambas" },
  ];
  const filtroAtivo =
    (filtro.marca && filtro.marca !== "todas") ||
    (filtro.status && filtro.status !== "todos") ||
    (filtro.tema && filtro.tema !== "todos") ||
    (filtro.pilar && filtro.pilar !== "todos") ||
    Boolean(filtro.busca);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      {/* Cabecalho: titulo, abas das visoes e nova ideia */}
      <div className="px-4 pt-3 espacoso:pt-5">
        <div className="flex items-center gap-3">
          <h1 className="flex min-w-0 items-center gap-2 text-lg font-bold text-marca-azulEscuro espacoso:text-xl">
            <Lightbulb size={20} className="shrink-0 text-marca-laranja" aria-hidden />
            <span className="truncate">Mapa de Ideias</span>
          </h1>
          {esperando > 0 && (
            <span className="hidden shrink-0 rounded-full bg-marca-laranja/10 px-2.5 py-1 text-xs font-semibold text-marca-laranja espacoso:inline">
              {esperando} esperando decisão
            </span>
          )}
          <button
            type="button"
            onClick={novaIdeiaAgora}
            disabled={!pronto}
            className="pressionavel ml-auto flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-marca bg-marca-laranja px-3 text-sm font-bold text-white transition hover:brightness-95 disabled:opacity-40"
          >
            <Plus size={16} aria-hidden /> <span className="hidden espacoso:inline">Nova ideia</span>
            <span className="espacoso:hidden">Nova</span>
          </button>
        </div>

        <div role="tablist" aria-label="Visões" className="mt-3 grid grid-cols-4 gap-1 rounded-marca bg-white p-1 shadow-card espacoso:inline-grid espacoso:w-auto">
          {VISOES.map((v) => {
            const ativa = visao === v.id;
            const Icone = v.icone;
            return (
              <button
                key={v.id}
                type="button"
                role="tab"
                aria-selected={ativa}
                onClick={() => trocarVisao(v.id)}
                className={`pressionavel flex min-h-[40px] items-center justify-center gap-1.5 rounded-marca px-2 text-[13px] font-semibold transition-colors espacoso:px-4 espacoso:text-sm ${
                  ativa ? "bg-marca-azulEscuro text-white" : "text-marca-cinza hover:text-marca-preto"
                }`}
              >
                <Icone size={15} aria-hidden />
                {v.rotulo}
              </button>
            );
          })}
        </div>

        {/* Filtros (os mesmos para as 4 visoes) */}
        <div className="sem-barra -mx-4 mt-2.5 flex items-center gap-2 overflow-x-auto px-4 pb-2.5">
          <div className="relative w-40 shrink-0 espacoso:w-56">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-marca-cinza" aria-hidden />
            <input
              type="search"
              value={filtro.busca ?? ""}
              onChange={(e) => setFiltro((f) => ({ ...f, busca: e.target.value }))}
              placeholder="Buscar"
              aria-label="Buscar ideias"
              className="w-full rounded-marca border border-marca-cinza/40 bg-white py-2 pl-9 pr-3 text-sm outline-none transition focus-visible:border-marca-laranja focus-visible:ring-2 focus-visible:ring-marca-laranja/40"
            />
          </div>
          <div className="w-48 shrink-0">
            <SeletorOpcao value={filtro.marca ?? "todas"} onChange={(v) => setFiltro((f) => ({ ...f, marca: v }))} opcoes={opcoesMarca} />
          </div>
          <div className="w-48 shrink-0">
            <SeletorOpcao
              value={filtro.status ?? "todos"}
              onChange={(v) => setFiltro((f) => ({ ...f, status: v as StatusIdeia | "todos" }))}
              opcoes={[{ valor: "todos", rotulo: "Todos os status" }, ...STATUS_IDEIA.map((s) => ({ valor: s, rotulo: ROTULO_STATUS[s] }))]}
            />
          </div>
          <div className="w-48 shrink-0">
            <SeletorOpcao
              value={filtro.tema ?? "todos"}
              onChange={(v) => setFiltro((f) => ({ ...f, tema: v }))}
              opcoes={[{ valor: "todos", rotulo: "Todos os temas" }, ...temas.map((t) => ({ valor: t, rotulo: t }))]}
            />
          </div>
          <div className="w-48 shrink-0">
            <SeletorOpcao
              value={filtro.pilar ?? "todos"}
              onChange={(v) => setFiltro((f) => ({ ...f, pilar: v as PilarIdeia | "todos" }))}
              opcoes={[{ valor: "todos", rotulo: "Todos os pilares" }, ...PILARES.map((p) => ({ valor: p, rotulo: ROTULO_PILAR[p] }))]}
            />
          </div>
          {filtroAtivo && (
            <button
              type="button"
              onClick={() => setFiltro({ marca: "todas", status: "todos", tema: "todos", pilar: "todos", busca: "" })}
              className="shrink-0 rounded-marca px-2 py-2 text-sm font-semibold text-marca-azulClaro"
            >
              Limpar
            </button>
          )}
        </div>
      </div>

      {(erroCarregar || erroSalvar || aviso) && (
        <p role="status" className="mx-4 mb-2 rounded-marca bg-marca-vermelho/10 px-3 py-2 text-sm font-semibold text-marca-vermelho">
          {erroCarregar
            ? "Não foi possível carregar as ideias. Recarregue a página; nada será gravado até carregar."
            : aviso ?? "Sem conexão: a última mudança ainda não foi salva. Ela será enviada assim que a internet voltar."}
        </p>
      )}

      {/* Conteudo da visao */}
      <div className="min-h-0 flex-1">
        {!pronto || visao === null ? (
          !erroCarregar && <p className="px-4 py-16 text-center text-sm text-marca-cinza">Carregando ideias...</p>
        ) : ideias.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 pb-24 text-center">
            <span className="flex h-14 w-14 items-center justify-center rounded-full bg-marca-laranja/10 text-marca-laranja">
              <Lightbulb size={26} aria-hidden />
            </span>
            <p className="text-base font-bold text-marca-azulEscuro">Nenhuma ideia ainda</p>
            <p className="max-w-sm text-sm text-marca-cinza">
              Peça ao Claude para mapear ideias de conteúdo (ele grava aqui pelo MCP do Kando) ou crie a primeira agora.
            </p>
            <button type="button" onClick={novaIdeiaAgora} className="pressionavel mt-1 flex min-h-[44px] items-center gap-1.5 rounded-marca bg-marca-laranja px-5 text-sm font-bold text-white">
              <Plus size={16} aria-hidden /> Nova ideia
            </button>
          </div>
        ) : visao === "quadro" ? (
          <QuadroIdeias ideias={filtradas} contagemLigacoes={contagemLigacoes} onAbrir={setAbertaId} onMudarStatus={mudarStatus} />
        ) : visao === "lista" ? (
          <ListaIdeias
            ideias={filtradas}
            onAbrir={setAbertaId}
            onMudarStatus={mudarStatus}
            onNota={(id, chave, nota) => {
              const i = ideiaPorId(id);
              if (i) atualizarIdeia(id, { notas: { ...i.notas, [chave]: nota } });
            }}
          />
        ) : visao === "mapa" ? (
          <MapaIdeias
            ideias={filtradas}
            todas={ideias}
            ligacoes={ligacoes}
            onAbrir={setAbertaId}
            onMover={(id, pos) => atualizarIdeia(id, { posicao: pos })}
            onLigar={(de, para, tipo) => {
              const erro = ligar(de, para, tipo);
              if (erro) setAviso(erro);
            }}
            onDesligar={desligar}
          />
        ) : (
          <RevisaoRapida
            ideias={filtradas}
            onDecidir={(id, status, motivo) => {
              const erro = definirStatus(id, status, motivo);
              if (erro) setAviso(erro);
              return erro;
            }}
            onComentar={(id, texto) => comentar(id, texto, "nota")}
            onAbrir={setAbertaId}
          />
        )}
      </div>

      {aberta && (
        <PainelIdeia
          ideia={aberta}
          novo={aberta.id === novaId}
          onFechar={fecharPainel}
          onAbrirOutra={setAbertaId}
          onDescartar={setDescartandoId}
          onVirarCard={setVirandoId}
          onMudarStatus={mudarStatus}
        />
      )}
      {descartando && (
        <DialogoDescartar
          ideia={descartando}
          onFechar={() => setDescartandoId(null)}
          onConfirmar={(motivo) => {
            const erro = definirStatus(descartando.id, "descartada", motivo);
            if (erro) setAviso(erro);
            setDescartandoId(null);
          }}
        />
      )}
      {virando && (
        <DialogoVirarCard
          ideia={virando}
          onFechar={() => setVirandoId(null)}
          onConfirmar={(destino) => {
            virarCard(virando.id, destino);
            setVirandoId(null);
          }}
        />
      )}
    </div>
  );
}
