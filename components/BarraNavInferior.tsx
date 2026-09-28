"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import {
  LayoutDashboard,
  LayoutGrid,
  CalendarDays,
  Timer,
  Play,
  Pause,
  type LucideIcon,
} from "lucide-react";
import { useBoard } from "@/lib/store";
import { useUltimaCampanha } from "@/lib/ultimaCampanha";
import { useApontamentos } from "@/lib/apontamentosProvider";
import { SEM_PROJETO, formatarRelogio, tempoTrabalhadoMs } from "@/lib/apontamentos";

/**
 * Barra de navegacao inferior (somente celular), em vidro e ao alcance do polegar,
 * presente em todas as telas (inclusive dentro de uma campanha). Guarda os destinos
 * principais e, no meio, o botao do timer: parado, comeca sem projeto (depois e so
 * digitar o nome do card); rodando, mostra o tempo e abre o card de tempo. No
 * desktop nao aparece (a navegacao continua no topo).
 *
 * Metricas segue em stand-by (fora do menu) ate a integracao com a IA; quando
 * voltar, basta adicionar um ItemNav para "/metricas".
 */
export default function BarraNavInferior() {
  const caminho = usePathname() ?? "";
  const { campanhaPorId } = useBoard();
  const ultima = useUltimaCampanha();

  // "Campanhas" volta para a ultima campanha aberta (se ainda existe); senao, lista.
  const hrefCampanhas = ultima && campanhaPorId(ultima) ? `/campanha/${ultima}` : "/campanhas";
  // Posicao (em quintos da barra) da aba ativa; o meio (2) e o timer. Ao tocar,
  // o destaque ja vai para a aba tocada, sem esperar a pagina carregar (resposta
  // na hora); quando o caminho muda, volta a seguir o caminho.
  const [tocada, setTocada] = useState<number | null>(null);
  useEffect(() => setTocada(null), [caminho]);
  const indice = indiceDaAba(caminho);
  const posicao = tocada ?? (indice < 0 ? -1 : indice >= 2 ? indice + 1 : indice);

  return (
    <nav
      aria-label="Navegação principal"
      className="vidro-nav relative z-30 flex items-stretch pb-[env(safe-area-inset-bottom)] espacoso:hidden"
    >
      {/* Um destaque so, que desliza ate a aba tocada (com um leve quique) */}
      <span
        aria-hidden
        className={`pointer-events-none absolute left-0 top-1.5 flex w-1/5 justify-center transition-[transform,opacity] duration-500 ease-mola motion-reduce:transition-none ${
          posicao < 0 ? "opacity-0" : "opacity-100"
        }`}
        style={{ transform: `translateX(${Math.max(0, posicao) * 100}%)` }}
      >
        <span className="h-8 w-14 rounded-full bg-marca-laranja/[0.12]" />
      </span>
      <ItemNav href="/" ativo={posicao === 0} icone={LayoutDashboard} onTocar={() => setTocada(0)}>
        Painel
      </ItemNav>
      <ItemNav href={hrefCampanhas} ativo={posicao === 1} icone={LayoutGrid} onTocar={() => setTocada(1)}>
        Campanhas
      </ItemNav>
      <BotaoTimerCentral />
      <ItemNav href="/calendario" ativo={posicao === 3} icone={CalendarDays} onTocar={() => setTocada(3)}>
        Calendário
      </ItemNav>
      <ItemNav href="/horas" ativo={posicao === 4} icone={Timer} onTocar={() => setTocada(4)}>
        Horas
      </ItemNav>
    </nav>
  );
}

/**
 * Ordem das abas da navegacao (0 Painel, 1 Campanhas, 2 Calendario, 3 Horas; -1
 * fora delas). Usada pelo destaque que desliza e pela direcao da troca de pagina.
 */
export function indiceDaAba(caminho: string): number {
  if (caminho === "/") return 0;
  if (caminho.startsWith("/campanha")) return 1;
  if (caminho.startsWith("/calendario")) return 2;
  if (caminho.startsWith("/horas")) return 3;
  return -1;
}

function ItemNav({
  href,
  ativo,
  icone: Icone,
  onTocar,
  children,
}: {
  href: string;
  ativo: boolean;
  icone: LucideIcon;
  onTocar: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onTocar}
      aria-current={ativo ? "page" : undefined}
      className={`pressionavel relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 px-1 pt-1.5 text-[11px] font-semibold transition-colors ${
        ativo ? "text-marca-laranja" : "text-marca-cinza"
      }`}
    >
      {/* O destaque que desliza fica na barra; aqui o icone da um "pulinho" ao
          virar a aba ativa (a chave troca e a animacao roda de novo). */}
      <span className="relative flex h-8 w-14 items-center justify-center">
        <span key={String(ativo)} className={ativo ? "motion-safe:animate-iconePop" : ""}>
          <Icone size={21} strokeWidth={ativo ? 2.4 : 2} aria-hidden />
        </span>
      </span>
      <span className="leading-none">{children}</span>
    </Link>
  );
}

/**
 * Botao do timer no meio da barra. Parado: "Iniciar" (sem projeto; o card
 * flutuante abre com o campo pronto para digitar). Rodando: o tempo correndo e,
 * ao tocar, abre o card de tempo para anotar, pausar ou parar.
 */
function BotaoTimerCentral() {
  const { timerAtivo, iniciarTimer } = useApontamentos();
  const [agoraMs, setAgoraMs] = useState(0);
  const rodando = Boolean(timerAtivo);
  const pausado = Boolean(timerAtivo?.pausadoEm);

  useEffect(() => {
    if (!rodando) return;
    setAgoraMs(Date.now());
    const id = window.setInterval(() => setAgoraMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [rodando]);

  function tocar() {
    if (!timerAtivo) iniciarTimer(SEM_PROJETO);
    else window.dispatchEvent(new CustomEvent("kando:abrir-timer"));
  }

  const Icone = !rodando ? Play : pausado ? Pause : Timer;

  return (
    <div className="relative flex flex-1 flex-col items-center justify-end pb-1.5">
      <button
        type="button"
        onClick={tocar}
        aria-label={rodando ? "Abrir o timer em andamento" : "Iniciar timer"}
        className={`pressionavel absolute -top-5 flex h-14 w-14 items-center justify-center rounded-full text-white shadow-modal ring-4 ring-marca-branco transition-colors duration-300 ${
          rodando && !pausado ? "bg-marca-azulEscuro" : pausado ? "bg-marca-cinza" : "bg-marca-laranja"
        }`}
      >
        {rodando && !pausado && (
          <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-marca-azulEscuro/30" />
        )}
        {/* Pula ao mudar de estado (iniciou, pausou, retomou, parou) */}
        <span key={!rodando ? "parado" : pausado ? "pausado" : "rodando"} className="motion-safe:animate-iconePop">
          <Icone size={24} strokeWidth={2.4} fill={!rodando ? "currentColor" : "none"} aria-hidden />
        </span>
      </button>
      <span
        className={`text-[11px] font-semibold leading-none ${
          rodando ? "font-mono tabular-nums text-marca-azulEscuro" : "text-marca-laranja"
        }`}
      >
        {rodando && timerAtivo ? formatarRelogio(tempoTrabalhadoMs(timerAtivo, agoraMs || Date.now())) : "Iniciar"}
      </span>
    </div>
  );
}
