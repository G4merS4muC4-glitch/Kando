"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Ban, ExternalLink, Link2, Pencil, Plus, Search, Send, SquareKanban, Trash2, X } from "lucide-react";
import { useBoard } from "@/lib/store";
import { useApontamentos } from "@/lib/apontamentosProvider";
import { useIdeias } from "@/lib/ideiasProvider";
import {
  CHAVES_NOTA,
  DICA_NOTA,
  FORMATOS_IDEIA,
  MARCA_AMBAS,
  ORIGENS,
  PILARES,
  ROTULO_COMENTARIO,
  ROTULO_FORMATO,
  ROTULO_LIGACAO,
  ROTULO_NOTA,
  ROTULO_ORIGEM,
  ROTULO_PILAR,
  ROTULO_STATUS,
  TIPOS_COMENTARIO,
  TIPOS_LIGACAO,
  cardExistenteDaIdeia,
  ligacoesDaIdeia,
  podeExcluir,
  pontuacao,
  semAcento,
} from "@/lib/ideias";
import type { ComentarioIdeia, Ideia, OrigemIdeia, PilarIdeia, StatusIdeia, TipoConteudo, TipoLigacao } from "@/lib/types";
import SeletorOpcao from "@/components/SeletorOpcao";
import SeletorData from "@/components/SeletorData";
import { CLASSE_CAMPO, CampoTexto, Estrelas, Rotulo, SeloIA, SeloStatus } from "./comuns";

const STATUS_BOTOES: StatusIdeia[] = ["nova", "em_analise", "aprovada"];

const dataHora = (iso: string) => {
  const d = new Date(iso);
  const dois = (n: number) => String(n).padStart(2, "0");
  return `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${dois(d.getHours())}:${dois(d.getMinutes())}`;
};

/**
 * Painel da ideia: gaveta lateral no desktop e tela cheia no celular. Tudo e
 * editavel no lugar (grava ao sair do campo): titulo, marca, formatos, tema,
 * pilar, resumo, fontes, janela, notas e teste do seguidor. Embaixo ficam as
 * ligacoes, o card e a linha do tempo de comentarios (a IA com o selo "IA").
 */
export default function PainelIdeia({
  ideia,
  novo = false,
  onFechar,
  onAbrirOutra,
  onDescartar,
  onVirarCard,
  onMudarStatus,
}: {
  ideia: Ideia;
  novo?: boolean; // acabou de ser criada: foca o titulo
  onFechar: () => void;
  onAbrirOutra: (id: string) => void;
  onDescartar: (id: string) => void;
  onVirarCard: (id: string) => void;
  onMudarStatus: (id: string, status: StatusIdeia) => void;
}) {
  const { marcas, cards, campanhaPorId, etapaPorId } = useBoard();
  const { autor } = useApontamentos();
  const { doc, temas, atualizarIdeia, comentar, editarComentario, ligar, desligar, excluir } = useIdeias();
  const [montado, setMontado] = useState(false);
  const [ligando, setLigando] = useState(false);
  const [buscaLigar, setBuscaLigar] = useState("");
  const [tipoLigar, setTipoLigar] = useState<TipoLigacao>("combina");
  const [textoComentario, setTextoComentario] = useState("");
  const [tipoComentario, setTipoComentario] = useState<ComentarioIdeia["tipo"]>("nota");
  const [editando, setEditando] = useState<{ id: string; texto: string } | null>(null);
  const [confirmarExcluir, setConfirmarExcluir] = useState(false);

  useEffect(() => {
    setMontado(true);
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") onFechar();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [onFechar]);

  // Trocou de ideia (pela lista de ligacoes): fecha o que estava aberto no painel.
  useEffect(() => {
    setLigando(false);
    setBuscaLigar("");
    setTextoComentario("");
    setEditando(null);
    setConfirmarExcluir(false);
  }, [ideia.id]);

  const id = ideia.id;
  const card = cardExistenteDaIdeia({ cards }, ideia);
  const ligacoes = ligacoesDaIdeia(doc, id);
  const descartada = ideia.status === "descartada";

  const candidatas = useMemo(() => {
    const jaLigadas = new Set(ligacoes.flatMap((l) => [l.de, l.para]));
    const b = semAcento(buscaLigar);
    return doc.ideias
      .filter((i) => i.id !== id && !jaLigadas.has(i.id) && i.status !== "descartada")
      .filter((i) => !b || semAcento(`${i.titulo} ${i.tema ?? ""}`).includes(b))
      .slice(0, 8);
  }, [doc.ideias, ligacoes, buscaLigar, id]);

  const opcoesMarca = [
    ...marcas.map((m) => ({ valor: m.id, rotulo: m.nome })),
    // Marca que a ideia ja tem mas nao esta mais cadastrada: continua aparecendo.
    ...(ideia.marca && ideia.marca !== MARCA_AMBAS && !marcas.some((m) => m.id === ideia.marca)
      ? [{ valor: ideia.marca, rotulo: ideia.marca }]
      : []),
    { valor: MARCA_AMBAS, rotulo: "Ambas" },
    { valor: "", rotulo: "Sem marca" },
  ];

  function alternarFormato(f: TipoConteudo) {
    const tem = ideia.formatos.includes(f);
    atualizarIdeia(id, { formatos: tem ? ideia.formatos.filter((x) => x !== f) : [...ideia.formatos, f] });
  }

  function enviarComentario() {
    if (!textoComentario.trim()) return;
    comentar(id, textoComentario, tipoComentario);
    setTextoComentario("");
  }

  function mudarFonte(indice: number, campo: "titulo" | "url", valor: string) {
    atualizarIdeia(id, { fontes: ideia.fontes.map((f, n) => (n === indice ? { ...f, [campo]: valor.trim() } : f)) });
  }

  if (!montado) return null;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex justify-end" role="dialog" aria-modal="true" aria-label={`Ideia: ${ideia.titulo}`}>
      <div className="absolute inset-0 hidden animate-fadeIn bg-marca-preto/40 backdrop-blur-[2px] espacoso:block" onClick={onFechar} aria-hidden />
      <div className="relative flex h-full w-full flex-col bg-marca-branco shadow-modal motion-safe:animate-entraDir espacoso:w-[560px] espacoso:max-w-[92vw]">
        {/* Cabecalho */}
        <header className="flex items-center gap-2 border-b border-marca-cinza/25 bg-white px-3 py-2.5 pt-[calc(0.625rem+env(safe-area-inset-top))] espacoso:px-5 espacoso:pt-2.5">
          <button
            type="button"
            onClick={onFechar}
            aria-label="Fechar"
            className="pressionavel flex h-10 w-10 shrink-0 items-center justify-center rounded-marca text-marca-cinza transition hover:bg-marca-branco hover:text-marca-preto"
          >
            <ArrowLeft size={20} className="espacoso:hidden" aria-hidden />
            <X size={20} className="hidden espacoso:block" aria-hidden />
          </button>
          <SeloStatus status={ideia.status} />
          {ideia.origem === "ia" && <SeloIA />}
          <span className="ml-auto text-xs font-semibold text-marca-cinza" title="Pontuação: força em dobro, democrático, urgência e o inverso do esforço">
            {pontuacao(ideia).toFixed(1)}/5
          </span>
        </header>

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 py-4 espacoso:px-5">
          {descartada && (
            <div className="rounded-marca border border-marca-cinza/30 bg-white px-3 py-2.5 text-sm">
              <p className="font-semibold text-marca-preto">Descartada{ideia.motivoDescarte ? `: ${ideia.motivoDescarte}` : ""}</p>
              <p className="mt-0.5 text-xs text-marca-cinza">A IA não repropõe este tema. Só você pode trazer de volta, escolhendo um status abaixo.</p>
            </div>
          )}

          {/* Status */}
          <div className="flex flex-wrap gap-1.5">
            {STATUS_BOTOES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => onMudarStatus(id, s)}
                aria-pressed={ideia.status === s}
                className={`pressionavel min-h-[40px] rounded-full px-3.5 text-sm font-semibold transition-colors ${
                  ideia.status === s ? "bg-marca-azulEscuro text-white" : "bg-white text-marca-preto shadow-card hover:bg-marca-azulEscuro/5"
                }`}
              >
                {ROTULO_STATUS[s]}
              </button>
            ))}
            {!descartada && (
              <button
                type="button"
                onClick={() => onDescartar(id)}
                className="pressionavel flex min-h-[40px] items-center gap-1.5 rounded-full bg-white px-3.5 text-sm font-semibold text-marca-vermelho shadow-card transition-colors hover:bg-marca-vermelho/5"
              >
                <Ban size={14} aria-hidden /> Descartar
              </button>
            )}
          </div>

          {/* Titulo */}
          <label className="block">
            <Rotulo dica="o gancho, como sairia na capa">Título</Rotulo>
            <CampoTexto
              valor={ideia.titulo}
              onGravar={(v) => v.trim() && atualizarIdeia(id, { titulo: v.trim() })}
              linhas={2}
              className="text-base font-semibold"
              autoFoco={novo}
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Rotulo>Marca</Rotulo>
              <SeletorOpcao value={ideia.marca} onChange={(v) => atualizarIdeia(id, { marca: v })} opcoes={opcoesMarca} />
            </div>
            <div>
              <Rotulo>Pilar</Rotulo>
              <SeletorOpcao
                value={ideia.pilar ?? ""}
                onChange={(v) => atualizarIdeia(id, { pilar: (v || undefined) as PilarIdeia | undefined })}
                opcoes={[{ valor: "", rotulo: "Sem pilar" }, ...PILARES.map((p) => ({ valor: p, rotulo: ROTULO_PILAR[p] }))]}
              />
            </div>
            <label className="block">
              <Rotulo>Tema</Rotulo>
              <CampoTexto
                valor={ideia.tema ?? ""}
                onGravar={(v) => atualizarIdeia(id, { tema: v })}
                placeholder="WhatsApp, Backup, IA…"
                lista="temas-ideias"
              />
              <datalist id="temas-ideias">
                {temas.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </label>
            <div>
              <Rotulo>Origem</Rotulo>
              <SeletorOpcao
                value={ideia.origem ?? ""}
                onChange={(v) => atualizarIdeia(id, { origem: (v || undefined) as OrigemIdeia | undefined })}
                opcoes={[{ valor: "", rotulo: "Não informada" }, ...ORIGENS.map((o) => ({ valor: o, rotulo: ROTULO_ORIGEM[o] }))]}
              />
            </div>
          </div>

          <div>
            <Rotulo dica="o primeiro vira o tipo do card">Formatos</Rotulo>
            <div className="flex flex-wrap gap-1.5">
              {FORMATOS_IDEIA.map((f) => {
                const ativo = ideia.formatos.includes(f);
                return (
                  <button
                    key={f}
                    type="button"
                    onClick={() => alternarFormato(f)}
                    aria-pressed={ativo}
                    className={`pressionavel min-h-[36px] rounded-full px-3 text-xs font-semibold transition-colors ${
                      ativo ? "bg-marca-laranja text-white" : "bg-white text-marca-cinza shadow-card hover:text-marca-preto"
                    }`}
                  >
                    {ROTULO_FORMATO[f]}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="block">
            <Rotulo dica="o que é e o que o seguidor ganha">Resumo</Rotulo>
            <CampoTexto valor={ideia.resumo} onGravar={(v) => atualizarIdeia(id, { resumo: v.trim() })} linhas={4} />
          </label>

          <label className="block">
            <Rotulo dica="em 1 frase">Teste do seguidor</Rotulo>
            <CampoTexto
              valor={ideia.testeSeguidor ?? ""}
              onGravar={(v) => atualizarIdeia(id, { testeSeguidor: v })}
              linhas={2}
              placeholder="O dono ganha algo concreto?"
            />
          </label>

          {/* Notas */}
          <div>
            <Rotulo>Notas</Rotulo>
            <div className="divide-y divide-marca-cinza/15 rounded-marca bg-white px-3 shadow-card">
              {CHAVES_NOTA.map((c) => (
                <div key={c} className="flex items-center justify-between gap-3 py-1.5">
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-marca-preto">{ROTULO_NOTA[c]}</span>
                    <span className="block truncate text-[11px] text-marca-cinza">{DICA_NOTA[c]}</span>
                  </span>
                  <Estrelas
                    valor={ideia.notas[c]}
                    onChange={(n) => atualizarIdeia(id, { notas: { ...ideia.notas, [c]: n } })}
                    tamanho={20}
                    rotulo={ROTULO_NOTA[c]}
                    cor={c === "esforco" ? "#044B8C" : undefined}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Janela */}
          <div>
            <Rotulo dica="quando faz sentido publicar">Janela</Rotulo>
            <div className="grid grid-cols-2 gap-3">
              <SeletorData
                value={ideia.janela?.de}
                onChange={(iso) => atualizarIdeia(id, { janela: { ...ideia.janela, de: iso } })}
                placeholder="De"
              />
              <SeletorData
                value={ideia.janela?.ate}
                onChange={(iso) => atualizarIdeia(id, { janela: { ...ideia.janela, ate: iso } })}
                placeholder="Até"
              />
            </div>
          </div>

          {/* Fontes */}
          <div>
            <Rotulo>Fontes</Rotulo>
            <ul className="space-y-2">
              {ideia.fontes.map((f, n) => (
                <li key={`${n}-${ideia.fontes.length}`} className="flex items-start gap-1.5">
                  <div className="grid min-w-0 flex-1 gap-1.5 espacoso:grid-cols-[2fr_3fr]">
                    <CampoTexto valor={f.titulo} onGravar={(v) => mudarFonte(n, "titulo", v)} placeholder="Título" ariaLabel="Título da fonte" />
                    <CampoTexto valor={f.url} onGravar={(v) => mudarFonte(n, "url", v)} placeholder="https://…" ariaLabel="Link da fonte" tipo="url" />
                  </div>
                  {f.url && (
                    <a
                      href={f.url}
                      target="_blank"
                      rel="noreferrer"
                      aria-label="Abrir a fonte"
                      className="flex h-[38px] w-9 shrink-0 items-center justify-center rounded-marca text-marca-azulClaro transition hover:bg-white"
                    >
                      <ExternalLink size={15} aria-hidden />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => atualizarIdeia(id, { fontes: ideia.fontes.filter((_, x) => x !== n) })}
                    aria-label="Remover a fonte"
                    className="flex h-[38px] w-9 shrink-0 items-center justify-center rounded-marca text-marca-cinza transition hover:bg-white hover:text-marca-vermelho"
                  >
                    <X size={15} aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => atualizarIdeia(id, { fontes: [...ideia.fontes, { titulo: "", url: "" }] })}
              className="mt-2 inline-flex min-h-[36px] items-center gap-1.5 rounded-marca px-2 text-sm font-semibold text-marca-azulClaro transition hover:bg-white"
            >
              <Plus size={15} aria-hidden /> Adicionar fonte
            </button>
          </div>

          <label className="block">
            <Rotulo dica="post que inspirou">Referência</Rotulo>
            <CampoTexto
              valor={ideia.referenciaUrl ?? ""}
              onGravar={(v) => atualizarIdeia(id, { referenciaUrl: v })}
              placeholder="https://…"
              tipo="url"
            />
          </label>

          {/* Ligacoes */}
          <div>
            <Rotulo>Ligações</Rotulo>
            {ligacoes.length > 0 && (
              <ul className="mb-2 space-y-1.5">
                {ligacoes.map((l) => {
                  const outraId = l.de === id ? l.para : l.de;
                  const outra = doc.ideias.find((i) => i.id === outraId);
                  return (
                    <li key={l.id} className="flex items-center gap-2 rounded-marca bg-white px-3 py-2 shadow-card">
                      <Link2 size={14} className="shrink-0 text-marca-laranja" aria-hidden />
                      <button type="button" onClick={() => onAbrirOutra(outraId)} className="min-w-0 flex-1 text-left">
                        <span className="block text-[11px] font-semibold uppercase tracking-wide text-marca-cinza">
                          {ROTULO_LIGACAO[l.tipo]}
                          {l.de !== id && l.tipo !== "combina" ? " (no sentido contrário)" : ""}
                        </span>
                        <span className="block truncate text-sm font-semibold text-marca-preto hover:text-marca-laranja">
                          {outra?.titulo ?? "Ideia removida"}
                        </span>
                        {l.nota && <span className="block truncate text-xs text-marca-cinza">{l.nota}</span>}
                      </button>
                      <button
                        type="button"
                        onClick={() => desligar(l.de, l.para)}
                        aria-label={`Remover a ligação com ${outra?.titulo ?? "a ideia"}`}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-marca text-marca-cinza transition hover:bg-marca-branco hover:text-marca-vermelho"
                      >
                        <X size={15} aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {ligando ? (
              <div className="rounded-marca bg-white p-3 shadow-card">
                <div className="grid gap-2 espacoso:grid-cols-[1fr_11rem]">
                  <div className="relative">
                    <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-marca-cinza" aria-hidden />
                    <input
                      autoFocus
                      type="search"
                      value={buscaLigar}
                      onChange={(e) => setBuscaLigar(e.target.value)}
                      placeholder="Buscar ideia"
                      aria-label="Buscar ideia para ligar"
                      className={`${CLASSE_CAMPO} pl-9`}
                    />
                  </div>
                  <SeletorOpcao
                    value={tipoLigar}
                    onChange={(v) => setTipoLigar(v as TipoLigacao)}
                    opcoes={TIPOS_LIGACAO.map((t) => ({ valor: t, rotulo: ROTULO_LIGACAO[t] }))}
                  />
                </div>
                <ul className="mt-2 max-h-56 overflow-y-auto">
                  {candidatas.map((i) => (
                    <li key={i.id}>
                      <button
                        type="button"
                        onClick={() => {
                          ligar(id, i.id, tipoLigar);
                          setLigando(false);
                          setBuscaLigar("");
                        }}
                        className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-marca px-2 text-left text-sm transition hover:bg-marca-branco"
                      >
                        <span className="min-w-0 truncate font-semibold text-marca-preto">{i.titulo}</span>
                        <span className="shrink-0 text-xs text-marca-cinza">{i.tema ?? ROTULO_STATUS[i.status]}</span>
                      </button>
                    </li>
                  ))}
                  {candidatas.length === 0 && <li className="px-2 py-3 text-sm text-marca-cinza">Nenhuma ideia para ligar.</li>}
                </ul>
                <button type="button" onClick={() => setLigando(false)} className="mt-1 min-h-[36px] px-2 text-sm font-semibold text-marca-cinza">
                  Cancelar
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setLigando(true)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-marca px-2 text-sm font-semibold text-marca-azulClaro transition hover:bg-white"
              >
                <Link2 size={15} aria-hidden /> Ligar a…
              </button>
            )}
          </div>

          {/* Card */}
          <div>
            <Rotulo>Card no quadro</Rotulo>
            {card ? (
              <Link
                href={`/campanha/${card.campanhaId}`}
                className="flex items-center gap-3 rounded-marca bg-white px-3 py-2.5 shadow-card transition hover:shadow-cardHover"
              >
                <SquareKanban size={18} className="shrink-0 text-marca-azulClaro" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-marca-preto">{card.titulo}</span>
                  <span className="block truncate text-xs text-marca-cinza">
                    {campanhaPorId(card.campanhaId)?.nome ?? "Campanha"} · {etapaPorId(card.etapa).titulo}
                  </span>
                </span>
                <ArrowRight size={16} className="shrink-0 text-marca-cinza" aria-hidden />
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => onVirarCard(id)}
                disabled={descartada}
                className="pressionavel flex min-h-[48px] w-full items-center justify-center gap-2 rounded-marca bg-marca-laranja px-4 text-sm font-bold text-white transition hover:brightness-95 disabled:opacity-40"
              >
                <SquareKanban size={17} aria-hidden /> Virar card
              </button>
            )}
          </div>

          {/* Comentarios */}
          <div>
            <Rotulo dica="o histórico não é apagado">Comentários</Rotulo>
            {ideia.comentarios.length > 0 && (
              <ol className="mb-3 space-y-2">
                {ideia.comentarios.map((c) => {
                  const meu = !c.ia && c.autor === autor.nome;
                  const emEdicao = editando?.id === c.id;
                  return (
                    <li
                      key={c.id}
                      className={`rounded-marca px-3 py-2.5 shadow-card ${c.ia ? "bg-[#F3EFFB]" : c.tipo === "decisao" ? "bg-marca-azulEscuro/5" : "bg-white"}`}
                    >
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-marca-cinza">
                        {c.ia && <SeloIA />}
                        <span className="text-marca-preto">{c.ia ? c.autor : c.autor.split("@")[0]}</span>
                        <span className="uppercase tracking-wide">{ROTULO_COMENTARIO[c.tipo]}</span>
                        <span className="ml-auto font-normal tabular-nums">
                          {dataHora(c.em)}
                          {c.editadoEm ? " · editado" : ""}
                        </span>
                        {meu && c.tipo !== "decisao" && !emEdicao && (
                          <button
                            type="button"
                            onClick={() => setEditando({ id: c.id, texto: c.texto })}
                            aria-label="Editar o meu comentário"
                            className="-my-1 rounded-marca p-1.5 text-marca-cinza transition hover:bg-marca-branco hover:text-marca-preto"
                          >
                            <Pencil size={13} aria-hidden />
                          </button>
                        )}
                      </div>
                      {emEdicao ? (
                        <div className="mt-2">
                          <textarea
                            autoFocus
                            value={editando.texto}
                            onChange={(e) => setEditando({ id: c.id, texto: e.target.value })}
                            rows={3}
                            aria-label="Editar comentário"
                            className={CLASSE_CAMPO}
                          />
                          <div className="mt-1.5 flex justify-end gap-2">
                            <button type="button" onClick={() => setEditando(null)} className="min-h-[36px] px-3 text-sm font-semibold text-marca-cinza">
                              Cancelar
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                editarComentario(id, c.id, editando.texto);
                                setEditando(null);
                              }}
                              className="min-h-[36px] rounded-marca bg-marca-azulEscuro px-3 text-sm font-semibold text-white"
                            >
                              Salvar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-marca-preto">{c.texto}</p>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
            <div className="rounded-marca bg-white p-2.5 shadow-card">
              <textarea
                value={textoComentario}
                onChange={(e) => setTextoComentario(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) enviarComentario();
                }}
                rows={2}
                placeholder="Escreva uma nota, crítica ou sugestão"
                aria-label="Novo comentário"
                className={`${CLASSE_CAMPO} border-transparent hover:border-transparent`}
              />
              <div className="mt-1.5 flex items-center gap-2">
                <div className="w-32">
                  <SeletorOpcao
                    value={tipoComentario}
                    onChange={(v) => setTipoComentario(v as ComentarioIdeia["tipo"])}
                    opcoes={TIPOS_COMENTARIO.map((t) => ({ valor: t, rotulo: ROTULO_COMENTARIO[t] }))}
                  />
                </div>
                <button
                  type="button"
                  onClick={enviarComentario}
                  disabled={!textoComentario.trim()}
                  className="pressionavel ml-auto flex min-h-[40px] items-center gap-1.5 rounded-marca bg-marca-azulEscuro px-4 text-sm font-bold text-white transition disabled:opacity-40"
                >
                  <Send size={14} aria-hidden /> Comentar
                </button>
              </div>
            </div>
          </div>

          {/* Rodape: excluir so a ideia nova; o resto se descarta */}
          <div className="border-t border-marca-cinza/20 pb-[env(safe-area-inset-bottom)] pt-3 text-xs text-marca-cinza">
            <p>
              Criada por {ideia.criadoPor.split("@")[0]} em {dataHora(ideia.criadoEm)}.
            </p>
            {podeExcluir(ideia) ? (
              confirmarExcluir ? (
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-sm text-marca-preto">Apagar esta ideia?</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!excluir(id)) onFechar();
                    }}
                    className="min-h-[36px] rounded-marca bg-marca-vermelho px-3 text-sm font-semibold text-white"
                  >
                    Apagar
                  </button>
                  <button type="button" onClick={() => setConfirmarExcluir(false)} className="min-h-[36px] px-2 text-sm font-semibold text-marca-cinza">
                    Cancelar
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmarExcluir(true)}
                  className="mt-1 inline-flex min-h-[36px] items-center gap-1.5 text-sm font-semibold text-marca-cinza transition hover:text-marca-vermelho"
                >
                  <Trash2 size={14} aria-hidden /> Excluir ideia
                </button>
              )
            ) : (
              <p className="mt-1">Ideia que já saiu de “Nova” não se apaga: descarte, para o histórico ficar.</p>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
