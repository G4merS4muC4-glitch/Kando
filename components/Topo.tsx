"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, LayoutGrid, CalendarDays, Lightbulb, Timer, Users } from "lucide-react";
import { useBoard } from "@/lib/store";
import { useOrg } from "@/lib/orgProvider";
import { supabaseConfigurado } from "@/lib/supabase/client";
import { useUltimaCampanha } from "@/lib/ultimaCampanha";
import { useIdeias } from "@/lib/ideiasProvider";
import BotaoSair from "./BotaoSair";
import IndicadorTimerTopo from "./apontamentos/IndicadorTimerTopo";
import SeletorOrg from "./org/SeletorOrg";
import { SinoLembretes } from "./CentralNotificacoes";

/**
 * Cabecalho global fixo, presente em todas as telas: wordmark a esquerda e
 * navegacao (Campanhas e Calendario) a direita. Fundo em azul escuro da marca.
 */
export default function Topo() {
  const caminho = usePathname();
  const { campanhaPorId } = useBoard();
  const { orgAtiva } = useOrg();
  const ultima = useUltimaCampanha();
  const naInicial = caminho === "/";
  const noCampanhas = caminho?.startsWith("/campanhas");
  const noCalendario = caminho?.startsWith("/calendario");
  const noHoras = caminho?.startsWith("/horas");
  const noIdeias = caminho?.startsWith("/ideias");
  // Ideias esperando decisao (novas ou em analise): o numero no atalho do celular.
  const { ideias } = useIdeias();
  const ideiasEsperando = ideias.filter((i) => i.status === "nova" || i.status === "em_analise").length;
  const noEquipe = caminho?.startsWith("/equipe");
  // So o dono, e so no modo online (com login), gerencia a equipe.
  const mostrarEquipe = orgAtiva?.papel === "dono" && supabaseConfigurado();
  // Detalhe de uma campanha (/campanha/<id>), nao a lista (/campanhas).
  const noCampanhaDetalhe = caminho?.startsWith("/campanha/");
  const naSecaoCampanhas = !!noCampanhas || !!noCampanhaDetalhe;
  // "Campanhas" volta para a ultima campanha aberta (se ainda existe); senao, lista.
  const hrefCampanhas = ultima && campanhaPorId(ultima) ? `/campanha/${ultima}` : "/campanhas";

  return (
    // No mobile, dentro de uma campanha a barra do topo some (a barra da campanha
    // ja tem voltar + contexto, e a navegacao fica na barra inferior): economiza
    // espaco. No desktop continua sempre visivel.
    <header
      className={`sticky top-0 z-30 bg-marca-azulEscuro text-white shadow-md ${
        noCampanhaDetalhe ? "hidden espacoso:block" : ""
      }`}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-2 espacoso:py-3">
        {/* Esquerda: logo + seletor da organizacao ativa. */}
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          {/* Simbolo laranja + logo completa (Kando by Brusoft) lado a lado */}
          <Link
            href="/"
            className="flex shrink-0 items-center gap-2.5"
            aria-label="Kando by Brusoft"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/kando-logo.svg"
              alt=""
              aria-hidden
              className="h-7 w-7 shrink-0 object-contain"
              width={28}
              height={28}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/kando-completa.svg"
              alt="Kando by Brusoft"
              className="hidden h-7 w-auto object-contain min-[420px]:block sm:h-8"
            />
          </Link>
          <span className="h-5 w-px shrink-0 bg-white/20" aria-hidden />
          <SeletorOrg />
        </div>

        {/* Indicador de timer + navegacao. No mobile, a navegacao e o timer migram
            para a barra inferior (ao alcance do polegar): aqui o topo fica enxuto
            (logo, lembretes e sair). */}
        <div className="flex items-center gap-2">
          <div className="hidden espacoso:block">
            <IndicadorTimerTopo />
          </div>
          {/* Celular: a barra de baixo ja esta cheia (4 abas e o timer), entao o
              Mapa de Ideias entra por aqui, com quantas ideias esperam decisao. */}
          <Link
            href="/ideias"
            aria-label={ideiasEsperando > 0 ? `Mapa de Ideias: ${ideiasEsperando} esperando decisão` : "Mapa de Ideias"}
            aria-current={noIdeias ? "page" : undefined}
            className={`pressionavel relative flex h-10 w-10 items-center justify-center rounded-marca transition-colors espacoso:hidden ${
              noIdeias ? "bg-marca-laranja text-white" : "text-white/85 hover:bg-white/10"
            }`}
          >
            <Lightbulb size={20} aria-hidden />
            {ideiasEsperando > 0 && !noIdeias && (
              <span className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-marca-laranja px-1 text-[10px] font-bold leading-none text-white ring-2 ring-marca-azulEscuro">
                {ideiasEsperando > 9 ? "9+" : ideiasEsperando}
              </span>
            )}
          </Link>
          <div className="espacoso:hidden">
            <SinoLembretes />
          </div>
          <nav className="hidden items-center gap-1 espacoso:flex">
            <LinkNav href="/" ativo={!!naInicial} icone={<LayoutDashboard size={16} aria-hidden />}>
              Painel
            </LinkNav>
            <LinkNav href={hrefCampanhas} ativo={naSecaoCampanhas} icone={<LayoutGrid size={16} aria-hidden />}>
              Campanhas
            </LinkNav>
            <LinkNav
              href="/calendario"
              ativo={!!noCalendario}
              icone={<CalendarDays size={16} aria-hidden />}
            >
              Calendário
            </LinkNav>
            <LinkNav href="/ideias" ativo={!!noIdeias} icone={<Lightbulb size={16} aria-hidden />}>
              Ideias
            </LinkNav>
            {/* Metricas em stand-by: aba removida do menu ate integrar a IA.
                O codigo (/metricas) continua intacto; e so readicionar o LinkNav
                para "/metricas" (icone BarChart3) quando reativar. */}
            <LinkNav href="/horas" ativo={!!noHoras} icone={<Timer size={16} aria-hidden />}>
              Horas
            </LinkNav>
            {mostrarEquipe && (
              <LinkNav href="/equipe" ativo={!!noEquipe} icone={<Users size={16} aria-hidden />}>
                Equipe
              </LinkNav>
            )}
          </nav>
          <BotaoSair />
        </div>
      </div>
    </header>
  );
}

function LinkNav({
  href,
  ativo,
  icone,
  children,
}: {
  href: string;
  ativo: boolean;
  icone: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className={`flex items-center gap-1.5 rounded-marca px-3 py-2 text-sm font-semibold transition ${
        ativo
          ? "bg-marca-laranja text-white"
          : "text-white/80 hover:bg-white/10 hover:text-white"
      }`}
      title={typeof children === "string" ? children : undefined}
    >
      {icone}
      <span className="hidden sm:inline">{children}</span>
    </Link>
  );
}
