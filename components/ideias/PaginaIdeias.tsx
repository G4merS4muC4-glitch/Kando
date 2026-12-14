"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import PreviaIdeia from "./PreviaIdeia";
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
  const { ideias, ligacoes, temas, pronto, erroCarregar, erroSalvar, ideiaPorId, criarIdeia, atualizarIdeia, posicionarIdeias, definirStatus, desfazerDecisao, comentar, ligar, desligar, virarCard, tudoSalvo } =
    useIdeias();
  const celular = useEhCelular();

  const [visao, setVisao] = useState<Visao | null>(null);
  const [filtro, setFiltro] = useState<FiltroIdeias>({ marca: "todas", status: "todos", tema: "todos", pilar: "todos", busca: "" });
  const [abertaId, setAbertaId] = useState<string | null>(null);
  const [novaId, setNovaId] = useState<string | null>(null);
  const [descartandoId, setDescartandoId] = useState<string | null>(null);
  const [virandoId, setVirandoId] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [filtrosAbertos, setFiltrosAbertos] = useState(false);
  const botaoFiltroRef = useRef<HTMLButtonElement>(null);
  const painelFiltroRef = useRef<HTMLDivElement>(null);
  const raizRef = useRef<HTMLDivElement>(null);

  // O painel de filtros fecha no Esc e ao clicar fora dele (o menu de um seletor
  // abre num portal, fora do painel: clicar numa opcao nao pode fechar).
  useEffect(() => {
    if (!filtrosAbertos) return;
    const aoPressionar = (e: PointerEvent) => {
      const alvo = e.target as Element | null;
      if (!alvo || painelFiltroRef.current?.contains(alvo) || botaoFiltroRef.current?.contains(alvo)) return;
      if (!raizRef.current?.contains(alvo)) return; // menu de seletor, no portal
      setFiltrosAbertos(false);
    };
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFiltrosAbertos(false);
    };
    document.addEventListener("pointerdown", aoPressionar, true);
    document.addEventListener("keydown", aoTeclar);
    return () => {
      document.removeEventListener("pointerdown", aoPressionar, true);
      document.removeEventListener("keydown", aoTeclar);
    };
  }, [filtrosAbertos]);

  // Visao inicial: a do link (?visao=), a ultima usada neste aparelho, ou a
  // revisao rapida no celular e o quadro no computador. `?ideia=<id>` abre o painel.
  useEffect(() => {
    if (celular === null || visao !== null) return;
    const params = new URLSearchParams(window.location.search);
    const pedida = params.get("visao") as Visao | null;
    const salva = window.localStorage.getItem(CHAVE_VISAO) as Visao | null;
    const valida = (v: Visao | null) => (v && VISOES.some((x) => x.id === v) ? v : null);
    // No celular abre sempre direto na revisao: e a tela de avaliar a qualquer hora.
    setVisao(valida(pedida) ?? (celular ? "revisao" : valida(salva) ?? "quadro"));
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
  const paraRevisao = useMemo(() => ordenarIdeias(filtrarIdeias(ideias, { marca: filtro.marca })), [ideias, filtro.marca]);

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
  const qtdFiltros = [
    filtro.marca && filtro.marca !== "todas",
    filtro.status && filtro.status !== "todos",
    filtro.tema && filtro.tema !== "todos",
    filtro.pilar && filtro.pilar !== "todos",
    Boolean(filtro.busca),
  ].filter(Boolean).length;

  const limparFiltro = () => setFiltro({ marca: "todas", status: "todos", tema: "todos", pilar: "todos", busca: "" });
  // No mapa a barra flutua por cima do desenho (o mapa ocupa a tela toda); nas
  // outras visoes ela fica numa linha so, e o resto da tela e do conteudo.
  const flutuante = visao === "mapa" && pronto && ideias.length > 0;
  // Revisao no celular: a ideia ocupa a tela, sem a barra da pagina (um botao da
  // propria revisao leva as outras visoes) e so com o filtro de marca.
  const revisaoCheia = visao === "revisao" && celular === true && pronto && ideias.length > 0;

  return (
    <div ref={raizRef} className="relative flex h-full min-h-0 min-w-0 flex-col">
      <h1 className="sr-only">Mapa de Ideias</h1>
      {/* Barra: visoes, filtro (a lupa) e nova ideia */}
      <div hidden={revisaoCheia} className={flutuante ? "pointer-events-none absolute inset-x-0 top-0 z-30 px-3 pt-3" : "relative z-30 px-3 pb-2 pt-3"}>
        <div className="flex items-center gap-2">
          <div
            role="tablist"
            aria-label="Visões"
            className="pointer-events-auto grid min-w-0 flex-1 grid-cols-4 gap-1 rounded-marca bg-white p-1 shadow-card espacoso:inline-grid espacoso:flex-none"
          >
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
                  className={`pressionavel flex min-h-[40px] items-center justify-center gap-1.5 rounded-marca px-1 text-[13px] font-semibold transition-colors espacoso:px-4 espacoso:text-sm ${
                    ativa ? "bg-marca-azulEscuro text-white" : "text-marca-cinza hover:text-marca-preto"
                  }`}
                >
                  <Icone size={15} className="hidden espacoso:block" aria-hidden />
                  {v.rotulo}
                </button>
              );
            })}
          </div>

          <button
            ref={botaoFiltroRef}
            type="button"
            onClick={() => setFiltrosAbertos((a) => !a)}
            aria-expanded={filtrosAbertos}
            aria-label={qtdFiltros > 0 ? `Buscar e filtrar (${qtdFiltros} em uso)` : "Buscar e filtrar"}
            title="Buscar e filtrar"
            className={`pressionavel pointer-events-auto relative flex h-12 w-12 shrink-0 items-center justify-center rounded-marca shadow-card transition-colors ${
              filtrosAbertos || qtdFiltros > 0 ? "bg-marca-azulEscuro text-white" : "bg-white text-marca-azulEscuro hover:bg-marca-branco"
            }`}
          >
            <Search size={18} aria-hidden />
            {qtdFiltros > 0 && (
              <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-marca-laranja px-1 text-[11px] font-bold text-white">
                {qtdFiltros}
              </span>
            )}
          </button>

          {esperando > 0 && (
            <span className="pointer-events-auto hidden shrink-0 rounded-full bg-white px-3 py-1.5 text-xs font-semibold text-marca-laranja shadow-card espacoso:inline">
              {esperando} esperando decisão
            </span>
          )}

          <button
            type="button"
            onClick={novaIdeiaAgora}
            disabled={!pronto}
            aria-label="Nova ideia"
            className="pressionavel pointer-events-auto flex h-12 shrink-0 items-center justify-center gap-1.5 rounded-marca bg-marca-laranja px-3.5 text-sm font-bold text-white shadow-card transition hover:brightness-95 disabled:opacity-40 espacoso:ml-auto espacoso:px-4"
          >
            <Plus size={18} aria-hidden /> <span className="hidden espacoso:inline">Nova ideia</span>
          </button>
        </div>

        {/* Busca e filtros (os mesmos para as 4 visoes), escondidos atras da lupa */}
        {filtrosAbertos && (
          <div
            ref={painelFiltroRef}
            role="search"
            className="pointer-events-auto absolute inset-x-3 top-full z-40 mt-2 animate-surgir rounded-marca border border-marca-cinza/20 bg-white p-3 shadow-modal espacoso:left-3 espacoso:right-auto espacoso:w-[440px]"
          >
            <div className="relative">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-marca-cinza" aria-hidden />
              <input
                type="search"
                autoFocus
                value={filtro.busca ?? ""}
                onChange={(e) => setFiltro((f) => ({ ...f, busca: e.target.value }))}
                placeholder="Buscar ideia"
                aria-label="Buscar ideias"
                className="w-full rounded-marca border border-marca-cinza/40 bg-white py-2.5 pl-9 pr-3 text-sm outline-none transition focus-visible:border-marca-laranja focus-visible:ring-2 focus-visible:ring-marca-laranja/40"
              />
            </div>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <SeletorOpcao value={filtro.marca ?? "todas"} onChange={(v) => setFiltro((f) => ({ ...f, marca: v }))} opcoes={opcoesMarca} />
              <SeletorOpcao
                value={filtro.status ?? "todos"}
                onChange={(v) => setFiltro((f) => ({ ...f, status: v as StatusIdeia | "todos" }))}
                opcoes={[{ valor: "todos", rotulo: "Todos os status" }, ...STATUS_IDEIA.map((s) => ({ valor: s, rotulo: ROTULO_STATUS[s] }))]}
              />
              <SeletorOpcao
                value={filtro.tema ?? "todos"}
                onChange={(v) => setFiltro((f) => ({ ...f, tema: v }))}
                opcoes={[{ valor: "todos", rotulo: "Todos os temas" }, ...temas.map((t) => ({ valor: t, rotulo: t }))]}
              />
              <SeletorOpcao
                value={filtro.pilar ?? "todos"}
                onChange={(v) => setFiltro((f) => ({ ...f, pilar: v as PilarIdeia | "todos" }))}
                opcoes={[{ valor: "todos", rotulo: "Todos os pilares" }, ...PILARES.map((p) => ({ valor: p, rotulo: ROTULO_PILAR[p] }))]}
              />
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 text-sm">
              <span className="text-marca-cinza">
                {filtradas.length} de {ideias.length} ideias
              </span>
              {filtroAtivo && (
                <button type="button" onClick={limparFiltro} className="rounded-marca px-2 py-1.5 font-semibold text-marca-azulClaro hover:underline">
                  Limpar filtros
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {(erroCarregar || aviso || (erroSalvar && visao !== "revisao")) && (
        <p
          role="status"
          className={`rounded-marca bg-[#FDE7E7] px-3 py-2 text-sm font-semibold text-marca-vermelho ${
            flutuante ? "absolute inset-x-3 top-[72px] z-20 shadow-card" : "mx-3 mb-2"
          }`}
        >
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
            onMover={posicionarIdeias}
            comBarra
            onLigar={(de, para, tipo) => {
              const erro = ligar(de, para, tipo);
              if (erro) setAviso(erro);
            }}
            onDesligar={desligar}
          />
        ) : (
          <RevisaoRapida
            ideias={revisaoCheia ? paraRevisao : filtradas}
            marcas={marcas}
            marcaFiltro={filtro.marca ?? "todas"}
            onMarcaFiltro={(marca) => setFiltro((f) => ({ ...f, marca }))}
            onDecidir={definirStatus}
            onDesfazer={desfazerDecisao}
            onComentar={(id, texto) => comentar(id, texto, "nota")}
            onAbrir={setAbertaId}
            onSair={revisaoCheia ? () => trocarVisao("quadro") : undefined}
            onVerAprovadas={() => {
              setFiltro({ marca: filtro.marca ?? "todas", status: "aprovada", tema: "todos", pilar: "todos", busca: "" });
              trocarVisao(celular ? "lista" : "quadro");
            }}
            semConexao={erroSalvar}
            tudoSalvo={tudoSalvo}
          />
        )}
      </div>

      <PreviaIdeia />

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
