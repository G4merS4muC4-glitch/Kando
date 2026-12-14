"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, type ReactNode } from "react";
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
              <Topo />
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
