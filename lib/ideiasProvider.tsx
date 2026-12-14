"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { CardConteudo, ComentarioIdeia, Ideia, IdeiasDoc, StatusIdeia, TipoConteudo, TipoLigacao } from "./types";
import {
  cardDaIdeia,
  cardExistenteDaIdeia,
  comentar as comentarNaIdeia,
  desligar as desligarIdeias,
  docVazio,
  excluirIdeia,
  ligar as ligarIdeias,
  limparJanela,
  mudarStatus,
  novaIdeia,
  registrarTema,
  temasDe,
  vincularCard,
  type AutorAcao,
  type DadosNovaIdeia,
} from "./ideias";
import { assinarIdeias, gravarIdeias, lerIdeias } from "./ideiasStorage";
import { agora, gerarId } from "./util";
import { useOrg } from "./orgProvider";
import { useBoard } from "./store";
import { useApontamentos } from "./apontamentosProvider";

/**
 * Estado central do Mapa de Ideias (espelha o ContagensProvider, mas com
 * gravacao protegida).
 *
 * Cada acao e uma pequena mutacao ("mude o status da ideia X"). Ela e aplicada
 * na tela na hora e entra numa fila; a fila grava com a versao lida do banco e,
 * se alguem (um colega ou a IA pelo MCP) gravou no meio, rele o documento e
 * reaplica so as mutacoes pendentes por cima. Assim aprovar pelo celular nunca
 * apaga o que a IA acabou de escrever, e vice-versa.
 *
 * Precisa estar dentro do BoardProvider (virar card) e do ApontamentosProvider
 * (de onde vem o autor ja resolvido pelo login).
 */

type Mutacao = (doc: IdeiasDoc) => void;

const TENTATIVAS = 4;

/** Campos que a tela pode editar direto (status, comentarios e card tem acao propria). */
export type CamposIdeia = Partial<
  Pick<
    Ideia,
    | "titulo"
    | "marca"
    | "formatos"
    | "tema"
    | "pilar"
    | "resumo"
    | "fontes"
    | "notas"
    | "testeSeguidor"
    | "janela"
    | "origem"
    | "referenciaUrl"
    | "posicao"
  >
>;

interface IdeiasStore {
  ideias: Ideia[];
  ligacoes: IdeiasDoc["ligacoes"];
  temas: string[]; // temas cadastrados + os usados em alguma ideia
  doc: IdeiasDoc;
  pronto: boolean;
  erroCarregar: boolean; // nao conseguiu ler: nada e gravado para nao apagar o que existe
  erroSalvar: boolean; // a ultima gravacao falhou (rede); tenta de novo na proxima acao
  tudoSalvo: boolean; // nada na fila: tudo o que foi feito ja esta no banco
  ideiaPorId: (id: string) => Ideia | undefined;
  criarIdeia: (dados: DadosNovaIdeia) => Ideia | null;
  atualizarIdeia: (id: string, campos: CamposIdeia) => void;
  /** Grava a posicao de varias ideias no mapa de uma vez (uma gravacao so). */
  posicionarIdeias: (posicoes: Record<string, { x: number; y: number }>) => void;
  /** Devolve a mensagem de erro (ex.: descartar sem motivo) ou null se deu certo. */
  definirStatus: (id: string, status: StatusIdeia, motivo?: string, comentarioId?: string) => string | null;
  /** Desfaz uma decisao recem-tomada: volta o status e tira a linha dela da conversa. */
  desfazerDecisao: (id: string, statusAntes: StatusIdeia, comentarioId: string) => void;
  comentar: (id: string, texto: string, tipo: ComentarioIdeia["tipo"]) => void;
  editarComentario: (ideiaId: string, comentarioId: string, texto: string) => void;
  ligar: (de: string, para: string, tipo: TipoLigacao, nota?: string) => string | null;
  desligar: (a: string, b: string) => void;
  excluir: (id: string) => string | null;
  /** Cria o card (ou reaproveita o que ja existe) e vincula. Nunca duplica. */
  virarCard: (id: string, destino: { campanhaId: string; etapa: string; tipo?: TipoConteudo }) => CardConteudo | null;
}

const IdeiasContext = createContext<IdeiasStore | null>(null);

const clonar = (doc: IdeiasDoc): IdeiasDoc => JSON.parse(JSON.stringify(doc)) as IdeiasDoc;

/** Aplica as mutacoes em ordem; a que nao se aplica mais (ex.: a ideia sumiu) e pulada. */
function aplicarTodas(doc: IdeiasDoc, mutacoes: Mutacao[]): void {
  for (const m of mutacoes) {
    try {
      m(doc);
    } catch {
      // A base mudou e esta mutacao perdeu o sentido: segue com as outras.
    }
  }
}

export function IdeiasProvider({ children }: { children: ReactNode }) {
  const { orgId } = useOrg();
  const { autor } = useApontamentos();
  const { cards, adicionarCardCompleto } = useBoard();
  const [doc, setDoc] = useState<IdeiasDoc>(docVazio);
  const [pronto, setPronto] = useState(false);
  const [erroCarregar, setErroCarregar] = useState(false);
  const [erroSalvar, setErroSalvar] = useState(false);
  const [naFila, setNaFila] = useState(0);

  const clienteId = useRef<string>(gerarId());
  const docRef = useRef(doc); // o que esta na tela (base + pendentes)
  docRef.current = doc;
  const baseRef = useRef<IdeiasDoc>(docVazio()); // ultima versao confirmada no banco
  const versaoRef = useRef<string | null>(null);
  const pendentesRef = useRef<Mutacao[]>([]);
  const gravandoRef = useRef(false);
  const mudouLaRef = useRef(false); // chegou aviso de mudanca enquanto gravava
  const podeGravarRef = useRef(false); // so depois de ler com sucesso
  const orgIdRef = useRef(orgId);
  orgIdRef.current = orgId;
  const autorRef = useRef(autor);
  autorRef.current = autor;
  const cardsRef = useRef(cards);
  cardsRef.current = cards;

  const mostrar = useCallback(() => {
    const visivel = clonar(baseRef.current);
    aplicarTodas(visivel, pendentesRef.current);
    docRef.current = visivel;
    setDoc(visivel);
  }, []);

  /** Rele do banco (aviso do realtime, volta para o app). Com gravacao em curso, fica para depois dela. */
  const recarregar = useCallback(async () => {
    const org = orgIdRef.current;
    if (!org || !podeGravarRef.current) return;
    if (gravandoRef.current || pendentesRef.current.length > 0) {
      mudouLaRef.current = true;
      return;
    }
    try {
      const lido = await lerIdeias(org);
      if (orgIdRef.current !== org || gravandoRef.current || pendentesRef.current.length > 0) return;
      if (lido.versao === versaoRef.current) return; // eco da minha propria gravacao
      baseRef.current = lido.doc;
      versaoRef.current = lido.versao;
      mostrar();
    } catch {
      // Sem rede: fica com o que tem; a proxima volta ao app tenta de novo.
    }
  }, [mostrar]);
  const recarregarRef = useRef(recarregar);
  recarregarRef.current = recarregar;

  /** Esvazia a fila: grava com a versao lida; em conflito rele e reaplica por cima. */
  const drenar = useCallback(async () => {
    if (gravandoRef.current || !podeGravarRef.current) return;
    gravandoRef.current = true;
    try {
      while (pendentesRef.current.length > 0) {
        const org = orgIdRef.current;
        if (!org) return;
        const lote = pendentesRef.current.slice();
        let gravou = false;
        for (let t = 0; t < TENTATIVAS && !gravou; t++) {
          const candidato = clonar(baseRef.current);
          aplicarTodas(candidato, lote);
          const r = await gravarIdeias(org, candidato, versaoRef.current, clienteId.current);
          if (orgIdRef.current !== org) return; // trocou de organizacao no meio
          if (r.ok) {
            baseRef.current = candidato;
            versaoRef.current = r.versao;
            gravou = true;
          } else {
            const lido = await lerIdeias(org); // alguem gravou no meio
            if (orgIdRef.current !== org) return;
            baseRef.current = lido.doc;
            versaoRef.current = lido.versao;
          }
        }
        if (!gravou) throw new Error("conflito repetido");
        pendentesRef.current.splice(0, lote.length);
        setNaFila(pendentesRef.current.length);
        setErroSalvar(false);
        mostrar();
      }
    } catch {
      // Rede caiu ou disputa demais: a fila fica guardada e a proxima acao (ou a
      // volta ao app) tenta de novo. A tela continua mostrando o que a pessoa fez.
      setErroSalvar(true);
    } finally {
      gravandoRef.current = false;
      if (mudouLaRef.current) {
        mudouLaRef.current = false;
        void recarregarRef.current();
      }
    }
  }, [mostrar]);
  const drenarRef = useRef(drenar);
  drenarRef.current = drenar;

  // Carrega as ideias da organizacao ativa e assina as mudancas.
  useEffect(() => {
    if (!orgId) return;
    let ativo = true;
    setPronto(false);
    setErroCarregar(false);
    setErroSalvar(false);
    podeGravarRef.current = false;
    pendentesRef.current = [];
    setNaFila(0);
    baseRef.current = docVazio();
    versaoRef.current = null;
    setDoc(docVazio());

    lerIdeias(orgId)
      .then((lido) => {
        if (!ativo) return;
        baseRef.current = lido.doc;
        versaoRef.current = lido.versao;
        podeGravarRef.current = true;
        mostrar();
        setPronto(true);
      })
      .catch(() => {
        if (ativo) setErroCarregar(true);
      });

    const cancelar = assinarIdeias(orgId, () => {
      if (ativo) void recarregarRef.current();
    });

    // No celular o tempo real para em segundo plano: confere ao voltar para o app.
    const aoVoltar = () => {
      if (document.visibilityState !== "visible") return;
      if (pendentesRef.current.length > 0) void drenarRef.current();
      else void recarregarRef.current();
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("online", aoVoltar);

    return () => {
      ativo = false;
      if (cancelar) cancelar();
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("online", aoVoltar);
    };
  }, [orgId, mostrar]);

  /**
   * Aplica uma mutacao na tela e poe na fila de gravacao. Se a regra recusar
   * (ex.: descartar sem motivo), nada muda e a mensagem volta para a tela mostrar.
   */
  const mutar = useCallback((m: Mutacao): string | null => {
    if (!podeGravarRef.current) return "As ideias ainda não carregaram.";
    const novo = clonar(docRef.current);
    try {
      m(novo);
    } catch (e) {
      return e instanceof Error ? e.message : "Não foi possível fazer isso.";
    }
    docRef.current = novo;
    setDoc(novo);
    pendentesRef.current.push(m);
    setNaFila(pendentesRef.current.length);
    void drenarRef.current();
    return null;
  }, []);

  const eu = (): AutorAcao => ({ nome: autorRef.current.nome });

  const criarIdeia = useCallback(
    (dados: DadosNovaIdeia): Ideia | null => {
      if (!dados.titulo.trim()) return null;
      const nova = novaIdeia({ origem: "samuel", ...dados }, autorRef.current.nome);
      const erro = mutar((d) => {
        if (d.ideias.some((i) => i.id === nova.id)) return;
        registrarTema(d, nova.tema);
        d.ideias.unshift(clonarIdeia(nova));
      });
      return erro ? null : nova;
    },
    [mutar]
  );

  const posicionarIdeias = useCallback(
    (posicoes: Record<string, { x: number; y: number }>) => {
      mutar((d) => {
        d.ideias.forEach((i) => {
          const p = posicoes[i.id];
          if (p) i.posicao = { x: p.x, y: p.y };
        });
      });
    },
    [mutar]
  );

  const atualizarIdeia = useCallback(
    (id: string, campos: CamposIdeia) => {
      mutar((d) => {
        const i = d.ideias.find((x) => x.id === id);
        if (!i) return;
        const { tema, pilar, testeSeguidor, janela, origem, referenciaUrl, ...resto } = campos;
        Object.assign(i, resto);
        // Opcionais: vazio limpa o campo (nao deixa "" nem undefined no documento).
        if ("tema" in campos) {
          if (tema?.trim()) {
            i.tema = tema.trim();
            registrarTema(d, i.tema);
          } else delete i.tema;
        }
        if ("pilar" in campos) {
          if (pilar) i.pilar = pilar;
          else delete i.pilar;
        }
        if ("origem" in campos) {
          if (origem) i.origem = origem;
          else delete i.origem;
        }
        if ("testeSeguidor" in campos) {
          if (testeSeguidor?.trim()) i.testeSeguidor = testeSeguidor.trim();
          else delete i.testeSeguidor;
        }
        if ("referenciaUrl" in campos) {
          if (referenciaUrl?.trim()) i.referenciaUrl = referenciaUrl.trim();
          else delete i.referenciaUrl;
        }
        if ("janela" in campos) {
          const j = limparJanela(janela);
          if (j) i.janela = j;
          else delete i.janela;
        }
        i.atualizadoEm = agora();
      });
    },
    [mutar]
  );

  const definirStatus = useCallback(
    (id: string, status: StatusIdeia, motivo?: string, idDaDecisao?: string): string | null => {
      const comentarioId = idDaDecisao ?? gerarId(); // fixo: reaplicar a mutacao nao duplica a decisao
      const autorAcao = eu();
      return mutar((d) => {
        const i = d.ideias.find((x) => x.id === id);
        if (!i) throw new Error("Esta ideia não existe mais.");
        mudarStatus(i, status, autorAcao, { motivo, comentarioId });
      });
    },
    [mutar]
  );

  const desfazerDecisao = useCallback(
    (id: string, statusAntes: StatusIdeia, comentarioId: string) => {
      mutar((d) => {
        const i = d.ideias.find((x) => x.id === id);
        if (!i) return;
        i.status = statusAntes;
        delete i.motivoDescarte;
        if (comentarioId) i.comentarios = i.comentarios.filter((c) => c.id !== comentarioId);
        i.atualizadoEm = agora();
      });
    },
    [mutar]
  );

  const comentar = useCallback(
    (id: string, texto: string, tipo: ComentarioIdeia["tipo"]) => {
      const comentarioId = gerarId();
      const autorAcao = eu();
      mutar((d) => {
        const i = d.ideias.find((x) => x.id === id);
        if (i) comentarNaIdeia(i, texto, tipo, autorAcao, comentarioId);
      });
    },
    [mutar]
  );

  const editarComentario = useCallback(
    (ideiaId: string, comentarioId: string, texto: string) => {
      const limpo = texto.trim();
      const meuNome = autorRef.current.nome;
      if (!limpo) return;
      mutar((d) => {
        const c = d.ideias.find((x) => x.id === ideiaId)?.comentarios.find((x) => x.id === comentarioId);
        // So o proprio autor corrige o que escreveu; comentario da IA nao se edita.
        if (!c || c.ia || c.autor !== meuNome || c.texto === limpo) return;
        c.texto = limpo;
        c.editadoEm = agora();
      });
    },
    [mutar]
  );

  const ligar = useCallback(
    (de: string, para: string, tipo: TipoLigacao, nota?: string): string | null => {
      const ligacaoId = gerarId();
      return mutar((d) => {
        ligarIdeias(d, de, para, tipo, nota, ligacaoId);
      });
    },
    [mutar]
  );

  const desligar = useCallback(
    (a: string, b: string) => {
      mutar((d) => {
        desligarIdeias(d, a, b);
      });
    },
    [mutar]
  );

  const excluir = useCallback(
    (id: string): string | null =>
      mutar((d) => {
        excluirIdeia(d, id);
      }),
    [mutar]
  );

  const virarCard = useCallback(
    (id: string, destino: { campanhaId: string; etapa: string; tipo?: TipoConteudo }): CardConteudo | null => {
      const ideia = docRef.current.ideias.find((i) => i.id === id);
      if (!ideia) return null;
      // Ja virou card (clicou de novo, ou a IA criou pelo MCP): so garante o vinculo.
      let card = cardExistenteDaIdeia({ cards: cardsRef.current }, ideia);
      if (!card) {
        card = cardDaIdeia(ideia, { ...destino, id: gerarId() });
        adicionarCardCompleto(card);
      }
      const cardId = card.id;
      const comentarioId = gerarId();
      const autorAcao = eu();
      mutar((d) => {
        const i = d.ideias.find((x) => x.id === id);
        if (i) vincularCard(i, cardId, autorAcao, comentarioId);
      });
      return card;
    },
    [mutar, adicionarCardCompleto]
  );

  const valor: IdeiasStore = useMemo(() => {
    const porId = new Map(doc.ideias.map((i) => [i.id, i]));
    return {
      ideias: doc.ideias,
      ligacoes: doc.ligacoes,
      temas: temasDe(doc),
      doc,
      pronto,
      erroCarregar,
      erroSalvar,
      tudoSalvo: naFila === 0 && !erroSalvar,
      ideiaPorId: (id: string) => porId.get(id),
      criarIdeia,
      atualizarIdeia,
      posicionarIdeias,
      definirStatus,
      desfazerDecisao,
      comentar,
      editarComentario,
      ligar,
      desligar,
      excluir,
      virarCard,
    };
  }, [doc, pronto, erroCarregar, erroSalvar, naFila, criarIdeia, atualizarIdeia, posicionarIdeias, definirStatus, desfazerDecisao, comentar, editarComentario, ligar, desligar, excluir, virarCard]);

  return <IdeiasContext.Provider value={valor}>{children}</IdeiasContext.Provider>;
}

const clonarIdeia = (i: Ideia): Ideia => JSON.parse(JSON.stringify(i)) as Ideia;

/** Hook para acessar o Mapa de Ideias. */
export function useIdeias(): IdeiasStore {
  const ctx = useContext(IdeiasContext);
  if (!ctx) throw new Error("useIdeias precisa estar dentro de <IdeiasProvider>");
  return ctx;
}
