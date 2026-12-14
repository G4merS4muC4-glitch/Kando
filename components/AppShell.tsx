"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { BoardProvider } from "@/lib/store";
import { ApontamentosProvider } from "@/lib/apontamentosProvider";
import { ContagensProvider } from "@/lib/contagensProvider";
import { IdeiasProvider } from "@/lib/ideiasProvider";
import { OrgProvider, useOrg } from "@/lib/orgProvider";
import Topo from "./Topo";
import BarraNavInferior, { indiceDaAba } from "./BarraNavInferior";
import CartaoTimerFlutuante from "./CartaoTimerFlutuante";
import CartaoContagemFlutuante from "./contagens/CartaoContagemFlutuante";
import CentralNotificacoes from "./CentralNotificacoes";
import AvisoErroCarregar from "./AvisoErroCarregar";
import GuardaSenha from "./GuardaSenha";

/**
 * Casca da aplicacao. Resolve primeiro a organizacao ativa (OrgProvider) e so
 * entao monta o estado do quadro (BoardProvider) e a navegacao. Na tela de
 * login e no painel publico do visitante, renderiza so o conteudo.
 */
export default function AppShell({ children }: { children: ReactNode }) {
  const caminho = usePathname();

  if (caminho === "/login" || caminho.startsWith("/c/") || caminho.startsWith("/sugerir/")) {
    return <>{children}</>;
  }

  return (
    <OrgProvider>
      <ShellComOrg>{children}</ShellComOrg>
    </OrgProvider>
  );
}

/** Decide, ja com a organizacao resolvida, o que renderizar. */
function ShellComOrg({ children }: { children: ReactNode }) {
  const caminho = usePathname();
  const router = useRouter();
  const { pronto, semOrg, orgId, erro } = useOrg();
  const naOnboarding = caminho.startsWith("/onboarding");

  // Direcao da entrada da pagina: comparada com a aba anterior uma vez por troca
  // de caminho (memo), para um re-render nao reiniciar a animacao no meio.
  const abaAnterior = useRef<number | null>(null);
  const animacaoEntrada = useMemo(() => {
    const atual = indiceDaAba(caminho);
    const antes = abaAnterior.current;
    if (antes === null || antes < 0 || atual < 0 || antes === atual) return "motion-safe:animate-entrarPagina";
    return atual > antes ? "motion-safe:animate-entraDir" : "motion-safe:animate-entraEsq";
  }, [caminho]);
  useEffect(() => {
    abaAnterior.current = indiceDaAba(caminho);
  }, [caminho]);

  // Logado e sem nenhuma organizacao: leva para criar a primeira.
  useEffect(() => {
    if (pronto && semOrg && !naOnboarding) router.replace("/onboarding");
  }, [pronto, semOrg, naOnboarding, router]);

  // O onboarding (criar organizacao) nao precisa do quadro nem da navegacao.
  if (naOnboarding) return <>{children}</>;

  // Aguardando resolver a organizacao (ou redirecionando para o onboarding).
  if (!pronto || semOrg || !orgId) {
    return <TelaCarregando erro={erro} />;
  }

  return (
    <GuardaSenha>
      <BoardProvider>
        <ApontamentosProvider>
          <ContagensProvider>
           <IdeiasProvider>
            <AvisoErroCarregar />
            <div className="flex h-dvh flex-col bg-marca-branco">
              {caminho === "/ideias" ? <TopoRecolhivel /> : <Topo />}
              {/* Cada pagina entra ao trocar de aba (a chave e o caminho: so anima
                  quando a pagina muda): pela direita indo para uma aba a direita,
                  pela esquerda voltando; subindo de leve nas demais trocas. */}
              <div key={caminho} className={`flex min-h-0 flex-1 flex-col ${animacaoEntrada}`}>
                {children}
              </div>
              {/* Barra de navegacao do mobile, com o timer no meio (no desktop some
                  e a navegacao fica no topo). O timer em andamento e o prazo
                  fixado aparecem nos cards flutuantes, sobre qualquer pagina. */}
              <BarraNavInferior />
              <CartaoTimerFlutuante />
              <CartaoContagemFlutuante />
              <CentralNotificacoes />
            </div>
           </IdeiasProvider>
          </ContagensProvider>
        </ApontamentosProvider>
      </BoardProvider>
    </GuardaSenha>
  );
}

/**
 * Topo da tela cheia (Ideias, no computador): a barra de navegacao fica
 * escondida acima da tela e desce quando o cursor encosta no topo; sobe de
 * novo quando o cursor se afasta. No celular (sem mouse) o topo fica normal.
 */
function TopoRecolhivel() {
  const [comMouse, setComMouse] = useState(false);
  const [visivel, setVisivel] = useState(true); // aparece ao chegar e se recolhe sozinha
  const caixa = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mq = window.matchMedia("(hover: hover) and (pointer: fine) and (min-width: 640px) and (min-height: 500px)");
    const aplicar = () => setComMouse(mq.matches);
    aplicar();
    mq.addEventListener("change", aplicar);
    return () => mq.removeEventListener("change", aplicar);
  }, []);

  useEffect(() => {
    if (!comMouse) return;
    const recolher = window.setTimeout(() => setVisivel(false), 1100);
    const aoMover = (e: MouseEvent) => {
      const altura = caixa.current?.offsetHeight ?? 64;
      if (e.clientY <= 6) {
        window.clearTimeout(recolher);
        setVisivel(true);
      } else if (e.clientY > altura + 56 && !caixa.current?.contains(document.activeElement)) setVisivel(false);
    };
    window.addEventListener("mousemove", aoMover, { passive: true });
    return () => {
      window.clearTimeout(recolher);
      window.removeEventListener("mousemove", aoMover);
    };
  }, [comMouse]);

  if (!comMouse) return <Topo />;
  return (
    <>
      <div
        ref={caixa}
        onFocusCapture={() => setVisivel(true)}
        className={`fixed inset-x-0 top-0 z-50 transition-transform duration-300 ease-suave motion-reduce:transition-none ${
          visivel ? "translate-y-0" : "-translate-y-full"
        }`}
      >
        <Topo />
      </div>
      {/* Puxador discreto: lembra que a barra esta ali em cima */}
      <span
        aria-hidden
        className={`pointer-events-none fixed left-1/2 top-0 z-40 h-1 w-16 -translate-x-1/2 rounded-b-full bg-marca-azulEscuro/35 transition-opacity duration-300 ${
          visivel ? "opacity-0" : "opacity-100"
        }`}
      />
    </>
  );
}

function TelaCarregando({ erro }: { erro: boolean }) {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-marca-branco px-4 text-center">
      {erro ? (
        <p className="max-w-xs text-sm text-marca-cinza">
          Não foi possível carregar suas organizações. Recarregue a página e tente de novo.
        </p>
      ) : (
        <p className="text-sm text-marca-cinza">Carregando...</p>
      )}
    </div>
  );
}
