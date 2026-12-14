"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  CalendarClock,
  Check,
  ChevronRight,
  Clock3,
  CloudOff,
  ExternalLink,
  LayoutGrid,
  MessageSquarePlus,
  Mic,
  PartyPopper,
  Undo2,
  X,
} from "lucide-react";
import { CHAVES_NOTA, ROTULO_FORMATO, ROTULO_NOTA, ROTULO_PILAR } from "@/lib/ideias";
import type { Ideia, MarcaOrg, StatusIdeia } from "@/lib/types";
import { SeloIA, resumoJanela, useMarcaDaIdeia } from "./comuns";

/**
 * Revisao rapida: uma ideia por vez, como uma pilha de cartas, para decidir com
 * o polegar. Arrastar para a direita aprova, para a esquerda descarta (pede o
 * motivo, que vira veto para a IA) e para cima deixa para depois. Os botoes de
 * baixo fazem o mesmo. Toda decisao pode ser desfeita por alguns segundos.
 *
 * O arraste mexe direto no elemento (sem passar pelo React a cada quadro) para
 * ficar liso no iPhone; o cartao tem `touch-action: none`, entao a pagina nao
 * rola junto.
 */

type Decisao = "aprovada" | "descartada";
type Gesto = Decisao | "depois";

interface Registro {
  id: string;
  status: Decisao;
  motivo?: string;
  comentarioId: string;
}
interface Ultima {
  tipo: Gesto;
  ideia: Ideia;
  statusAntes: StatusIdeia;
  comentarioId?: string;
}
interface Pose {
  x: number;
  y: number;
  rot: number;
}

const MOTIVOS = ["Tema fraco", "Já fizemos", "Muito técnico", "Não é a cara da marca", "Fora de época"];
const CHAVE_DIARIO = "kando:ideias:revisao-diario";
const TEMPO_DESFAZER = 6000;
const TOQUE_PX = 7;
const MOLA = "cubic-bezier(0.34, 1.56, 0.64, 1)";
const SUAVE = "cubic-bezier(0.22, 1, 0.36, 1)";

const ROTULO_GESTO: Record<Gesto, string> = { aprovada: "Aprovada", descartada: "Descartada", depois: "Depois" };
const COR_GESTO: Record<Gesto, string> = { aprovada: "#16A34A", descartada: "#EC1313", depois: "#8790AB" };

const novoId = () => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
const limitar = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
const semMovimento = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const vibrar = (ms: number) => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // aparelho sem vibracao (iPhone): segue sem
  }
};

// Diario das decisoes: fica no aparelho ate o banco confirmar. Se a internet
// cair e o app for fechado, a decisao e refeita na proxima vez que abrir.
function lerDiario(): Registro[] {
  try {
    const bruto = JSON.parse(window.localStorage.getItem(CHAVE_DIARIO) ?? "[]");
    return Array.isArray(bruto) ? (bruto as Registro[]) : [];
  } catch {
    return [];
  }
}
function gravarDiario(lista: Registro[]) {
  try {
    if (lista.length === 0) window.localStorage.removeItem(CHAVE_DIARIO);
    else window.localStorage.setItem(CHAVE_DIARIO, JSON.stringify(lista));
  } catch {
    // sem localStorage: a fila em memoria continua valendo enquanto o app estiver aberto
  }
}

const transformar = (p: Pose) => `translate3d(${p.x}px, ${p.y}px, 0) rotate(${p.rot}deg)`;

export default function RevisaoRapida({
  ideias,
  marcas,
  marcaFiltro,
  onMarcaFiltro,
  onDecidir,
  onDesfazer,
  onComentar,
  onAbrir,
  onSair,
  onVerAprovadas,
  semConexao,
  tudoSalvo,
}: {
  ideias: Ideia[]; // ja filtradas e na ordem padrao (urgencia, depois forca)
  marcas: MarcaOrg[];
  marcaFiltro: string; // "todas" ou o id da marca
  onMarcaFiltro: (marca: string) => void;
  onDecidir: (id: string, status: StatusIdeia, motivo: string | undefined, comentarioId: string) => string | null;
  onDesfazer: (id: string, statusAntes: StatusIdeia, comentarioId: string) => void;
  onComentar: (id: string, texto: string) => void;
  onAbrir: (id: string) => void;
  onSair?: () => void; // no celular a barra da pagina some: este botao leva as outras visoes
  onVerAprovadas: () => void;
  semConexao: boolean;
  tudoSalvo: boolean;
}) {
  const [puladas, setPuladas] = useState<string[]>([]);
  const [contagem, setContagem] = useState({ aprovadas: 0, descartadas: 0 });
  const [ultima, setUltima] = useState<Ultima | null>(null);
  const [fantasma, setFantasma] = useState<{ chave: string; ideia: Ideia; tipo: Gesto; de: Pose; para: Pose } | null>(null);
  const [folha, setFolha] = useState<"descartar" | "comentar" | "detalhes" | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const pendentes = useMemo(() => ideias.filter((i) => i.status === "nova" || i.status === "em_analise"), [ideias]);
  const fila = useMemo(() => pendentes.filter((i) => !puladas.includes(i.id)), [pendentes, puladas]);
  const atual = fila[0];
  const proximas = fila.slice(1, 3);
  const depois = pendentes.length - fila.length;
  const feitas = contagem.aprovadas + contagem.descartadas;
  const total = pendentes.length + feitas;
  const posicao = Math.min(total, feitas + depois + 1);

  // ----- Diario (decisao guardada ate o banco confirmar) -----
  const ideiasRef = useRef(ideias);
  ideiasRef.current = ideias;
  const onDecidirRef = useRef(onDecidir);
  onDecidirRef.current = onDecidir;
  useEffect(() => {
    const diario = lerDiario();
    if (diario.length === 0) return;
    const manter = diario.filter((r) => {
      const i = ideiasRef.current.find((x) => x.id === r.id);
      if (!i) return true; // fora do filtro de agora: fica guardada
      if (i.status !== "nova" && i.status !== "em_analise") return false; // ja chegou no banco
      return onDecidirRef.current(r.id, r.status, r.motivo, r.comentarioId) === null;
    });
    gravarDiario(manter);
  }, []);
  const salvoAntes = useRef(tudoSalvo);
  useEffect(() => {
    if (tudoSalvo && !salvoAntes.current) gravarDiario([]);
    salvoAntes.current = tudoSalvo;
  }, [tudoSalvo]);

  // ----- Desfazer e avisos curtos -----
  useEffect(() => {
    if (!ultima) return;
    const t = window.setTimeout(() => setUltima(null), TEMPO_DESFAZER);
    return () => window.clearTimeout(t);
  }, [ultima]);
  useEffect(() => {
    if (!aviso) return;
    const t = window.setTimeout(() => setAviso(null), 2600);
    return () => window.clearTimeout(t);
  }, [aviso]);

  // ----- Cartao de cima: arraste -----
  const pilhaRef = useRef<HTMLDivElement>(null);
  const cartaoRef = useRef<HTMLDivElement>(null);
  const carimbos = useRef<Record<Gesto, HTMLSpanElement | null>>({ aprovada: null, descartada: null, depois: null });
  const arrasto = useRef<{ ponteiro: number; x0: number; y0: number; t0: number; x: number; y: number; mexeu: boolean; passou: Gesto | null } | null>(null);
  const voltando = useRef<{ id: string; tipo: Gesto } | null>(null);
  const arrastou = useRef(false);

  const medidas = () => {
    const r = pilhaRef.current?.getBoundingClientRect();
    const w = r?.width ?? 360;
    const h = r?.height ?? 560;
    return { w, h, limiarX: Math.max(84, w * 0.27), limiarY: Math.max(96, h * 0.2) };
  };

  function pintar(x: number, y: number, comTransicao = false) {
    const el = cartaoRef.current;
    if (!el) return;
    const { limiarX, limiarY } = medidas();
    el.style.transition = comTransicao ? `transform 440ms ${MOLA}` : "none";
    el.style.transform = x === 0 && y === 0 ? "" : transformar({ x, y, rot: limitar(x * 0.055, -15, 15) });
    const paraCima = -y > Math.abs(x) * 1.1;
    const forca: Record<Gesto, number> = {
      aprovada: paraCima ? 0 : limitar(x / limiarX, 0, 1),
      descartada: paraCima ? 0 : limitar(-x / limiarX, 0, 1),
      depois: paraCima ? limitar(-y / limiarY, 0, 1) : 0,
    };
    (Object.keys(forca) as Gesto[]).forEach((g) => {
      const c = carimbos.current[g];
      if (!c) return;
      c.style.transition = comTransicao ? "opacity 200ms ease-out" : "none";
      c.style.opacity = String(forca[g]);
      c.style.transform = `rotate(${g === "aprovada" ? -12 : g === "descartada" ? 12 : 0}deg) scale(${0.86 + forca[g] * 0.14})`;
    });
  }

  function direcao(x: number, y: number, vx = 0, vy = 0): Gesto | null {
    const { limiarX, limiarY } = medidas();
    const rapido = 0.55; // px por ms: um peteleco curto tambem decide
    if (-y > Math.abs(x) * 1.1 && (-y > limiarY || (-vy > rapido && -y > 40))) return "depois";
    if (x > limiarX || (vx > rapido && x > 40)) return "aprovada";
    if (x < -limiarX || (vx < -rapido && x < -40)) return "descartada";
    return null;
  }

  function aoPressionar(e: React.PointerEvent<HTMLDivElement>) {
    if (arrasto.current || folha) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    arrastou.current = false;
    arrasto.current = { ponteiro: e.pointerId, x0: e.clientX, y0: e.clientY, t0: e.timeStamp, x: 0, y: 0, mexeu: false, passou: null };
  }
  function aoMover(e: React.PointerEvent<HTMLDivElement>) {
    const a = arrasto.current;
    if (!a || a.ponteiro !== e.pointerId) return;
    a.x = e.clientX - a.x0;
    a.y = e.clientY - a.y0;
    if (!a.mexeu) {
      if (Math.hypot(a.x, a.y) < TOQUE_PX) return;
      a.mexeu = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ponteiro ja solto: o arraste termina no proximo evento
      }
    }
    // Para baixo o cartao quase nao vai (nao ha gesto para baixo).
    pintar(a.x, a.y > 0 ? a.y * 0.25 : a.y);
    const d = direcao(a.x, a.y);
    if (d !== a.passou) {
      a.passou = d;
      if (d) vibrar(12);
    }
  }
  // Toque sem arrastar abre os detalhes (menos em cima de um botao ou link). Vai
  // no clique, e nao no soltar do dedo, para o clique nao cair na folha que abriu.
  function aoTocar(e: React.MouseEvent<HTMLDivElement>) {
    if (arrastou.current) {
      arrastou.current = false;
      return;
    }
    if (!(e.target as Element).closest("a, button")) setFolha("detalhes");
  }
  function aoSoltar(e: React.PointerEvent<HTMLDivElement>) {
    const a = arrasto.current;
    if (!a || a.ponteiro !== e.pointerId) return;
    arrasto.current = null;
    if (!atual) return;
    arrastou.current = a.mexeu;
    if (!a.mexeu) return; // toque sem arrastar: quem trata e o clique (aoTocar)
    const dt = Math.max(1, e.timeStamp - a.t0);
    const d = e.type === "pointercancel" ? null : direcao(a.x, a.y, a.x / dt, a.y / dt);
    const pose: Pose = { x: a.x, y: a.y > 0 ? a.y * 0.25 : a.y, rot: limitar(a.x * 0.055, -15, 15) };
    if (d === "aprovada") decidir("aprovada", undefined, pose);
    else if (d === "depois") pular(pose);
    else {
      pintar(0, 0, true);
      if (d === "descartada") setFolha("descartar");
    }
  }

  // Cartao novo em cima: limpa o que o arraste deixou; se voltou de um
  // "desfazer", entra voando do lado por onde saiu.
  useLayoutEffect(() => {
    const el = cartaoRef.current;
    if (!el) return;
    el.style.transition = "";
    el.style.transform = "";
    (Object.keys(carimbos.current) as Gesto[]).forEach((g) => {
      const c = carimbos.current[g];
      if (c) c.style.opacity = "0";
    });
    const v = voltando.current;
    voltando.current = null;
    if (!v || v.id !== atual?.id || semMovimento()) return;
    const { w, h } = medidas();
    const de: Pose = v.tipo === "aprovada" ? { x: w * 1.2, y: 30, rot: 20 } : v.tipo === "descartada" ? { x: -w * 1.2, y: 30, rot: -20 } : { x: 0, y: -h * 1.1, rot: 0 };
    el.animate([{ transform: transformar(de) }, { transform: "translate3d(0,0,0) rotate(0deg)" }], { duration: 460, easing: MOLA });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [atual?.id]);

  // ----- Acoes -----
  function sair(ideia: Ideia, tipo: Gesto, de: Pose) {
    const { w, h } = medidas();
    const para: Pose =
      tipo === "aprovada"
        ? { x: w * 1.35, y: de.y + 50, rot: 24 }
        : tipo === "descartada"
          ? { x: -w * 1.35, y: de.y + 50, rot: -24 }
          : { x: de.x, y: -h * 1.15, rot: de.rot };
    setFantasma({ chave: `${ideia.id}-${Date.now()}`, ideia, tipo, de, para });
  }

  function decidir(status: Decisao, motivo: string | undefined, de: Pose = { x: 0, y: 0, rot: 0 }) {
    if (!atual) return;
    const comentarioId = novoId();
    const erro = onDecidir(atual.id, status, motivo, comentarioId);
    if (erro) {
      pintar(0, 0, true);
      setAviso(erro);
      return;
    }
    gravarDiario([...lerDiario().filter((r) => r.id !== atual.id), { id: atual.id, status, motivo, comentarioId }]);
    sair(atual, status, de);
    setContagem((c) => (status === "aprovada" ? { ...c, aprovadas: c.aprovadas + 1 } : { ...c, descartadas: c.descartadas + 1 }));
    setUltima({ tipo: status, ideia: atual, statusAntes: atual.status, comentarioId });
    setFolha(null);
  }

  function pular(de: Pose = { x: 0, y: 0, rot: 0 }) {
    if (!atual) return;
    sair(atual, "depois", de);
    setPuladas((p) => [...p, atual.id]);
    setUltima({ tipo: "depois", ideia: atual, statusAntes: atual.status });
  }

  function desfazer() {
    if (!ultima) return;
    const { ideia, tipo } = ultima;
    voltando.current = { id: ideia.id, tipo };
    setFantasma(null);
    if (tipo === "depois") setPuladas((p) => p.filter((id) => id !== ideia.id));
    else {
      onDesfazer(ideia.id, ultima.statusAntes, ultima.comentarioId ?? "");
      gravarDiario(lerDiario().filter((r) => r.id !== ideia.id));
      setContagem((c) => (tipo === "aprovada" ? { ...c, aprovadas: Math.max(0, c.aprovadas - 1) } : { ...c, descartadas: Math.max(0, c.descartadas - 1) }));
    }
    setUltima(null);
    vibrar(8);
  }

  // Teclado (no computador): setas decidem, Z desfaz.
  const teclas = useRef({ decidir, pular, desfazer });
  teclas.current = { decidir, pular, desfazer };
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (folha || e.metaKey || e.ctrlKey || e.altKey) return;
      const alvo = e.target as HTMLElement | null;
      if (alvo && (alvo.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "ArrowRight") teclas.current.decidir("aprovada", undefined);
      else if (e.key === "ArrowLeft") setFolha("descartar");
      else if (e.key === "ArrowUp") teclas.current.pular();
      else if (e.key.toLowerCase() === "z") teclas.current.desfazer();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [folha]);

  const fecharFolha = useCallback(() => setFolha(null), []);
  const filtros = marcas.length > 1 ? [{ id: "todas", nome: "Todas", cor: "" }, ...marcas] : [];

  return (
    <div className="revisao relative mx-auto flex h-full w-full max-w-xl select-none flex-col overflow-hidden overscroll-none bg-[var(--rv-fundo)] text-[color:var(--rv-texto)]">
      {/* Progresso: barra fininha e "4 de 12" */}
      <div className="h-1 w-full bg-[var(--rv-trilho)]" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={feitas + depois}>
        <div
          className="h-full rounded-r-full bg-marca-laranja transition-[width] duration-500 ease-suave"
          style={{ width: `${total === 0 ? 100 : ((feitas + depois) / total) * 100}%` }}
        />
      </div>
      <div className="flex min-h-[48px] items-center gap-1.5 pl-3 pr-1.5 pt-1.5">
        <div className="sem-barra flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" role="radiogroup" aria-label="Marca">
          {filtros.map((m) => {
            const ativo = (marcaFiltro || "todas") === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={ativo}
                onClick={() => onMarcaFiltro(m.id)}
                className={`pressionavel flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold transition-colors ${
                  ativo ? "bg-[var(--rv-chipAtivo)] text-[color:var(--rv-chipAtivoTexto)]" : "bg-[var(--rv-chip)] text-[color:var(--rv-suave)]"
                }`}
              >
                {m.cor && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: m.cor }} aria-hidden />}
                {m.nome}
              </button>
            );
          })}
        </div>
        {semConexao && (
          <span className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-marca-laranja" title="Sem internet: as decisões ficam guardadas e são enviadas quando ela voltar.">
            <CloudOff size={14} aria-hidden /> guardado
          </span>
        )}
        {total > 0 && atual && (
          <span className="shrink-0 text-[13px] font-semibold tabular-nums text-[color:var(--rv-suave)]">
            {posicao} de {total}
          </span>
        )}
        {onSair && (
          <button
            type="button"
            onClick={onSair}
            aria-label="Ver quadro, lista e mapa"
            className="pressionavel flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[color:var(--rv-suave)]"
          >
            <LayoutGrid size={19} aria-hidden />
          </button>
        )}
      </div>

      {/* Pilha de cartas */}
      <div className="relative min-h-0 flex-1 px-3 pb-2 pt-1.5">
        <div ref={pilhaRef} className="relative h-full">
          {!atual ? (
            <Fim
              pendentes={pendentes.length}
              depois={depois}
              contagem={contagem}
              onRever={() => setPuladas([])}
              onVerAprovadas={onVerAprovadas}
            />
          ) : (
            <>
              {[...proximas].reverse().map((i) => {
                const nivel = proximas.indexOf(i) + 1;
                return (
                  <div
                    key={i.id}
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 bottom-5 top-0 origin-bottom transition-transform duration-300 ease-suave motion-reduce:transition-none"
                    style={{ transform: `translate3d(0, ${nivel * 9}px, 0) scale(${1 - nivel * 0.05})`, zIndex: 3 - nivel }}
                  >
                    <CartaoConteudo ideia={i} apagado />
                  </div>
                );
              })}
              <div
                key={atual.id}
                ref={cartaoRef}
                onPointerDown={aoPressionar}
                onPointerMove={aoMover}
                onPointerUp={aoSoltar}
                onPointerCancel={aoSoltar}
                onClick={aoTocar}
                onDragStart={(e) => e.preventDefault()}
                className="absolute inset-x-0 bottom-5 top-0 z-[5] cursor-grab touch-none transition-transform duration-300 ease-suave will-change-transform active:cursor-grabbing motion-reduce:transition-none"
                style={{ WebkitTouchCallout: "none", WebkitTapHighlightColor: "transparent" }}
              >
                <CartaoConteudo ideia={atual} onDetalhes={() => setFolha("detalhes")}>
                  {(Object.keys(ROTULO_GESTO) as Gesto[]).map((g) => (
                    <Carimbo key={g} tipo={g} refEl={(el) => (carimbos.current[g] = el)} />
                  ))}
                </CartaoConteudo>
              </div>
            </>
          )}
          {fantasma && <Fantasma key={fantasma.chave} {...fantasma} onFim={() => setFantasma(null)} />}
        </div>
      </div>

      {/* Desfazer e avisos: logo acima dos botoes, ao alcance do polegar */}
      <div className="pointer-events-none relative z-10 flex h-0 justify-center" aria-live="polite">
        {aviso ? (
          <p className={`absolute ${atual ? "-bottom-3" : "bottom-12"} flex h-11 max-w-[92%] animate-subirSheet items-center rounded-full bg-[var(--rv-toast)] px-5 text-sm font-semibold text-white shadow-modal`}>
            <span className="truncate">{aviso}</span>
          </p>
        ) : (
          ultima && (
            // O aviso inteiro e o botao: cabe no vao entre o cartao e os botoes.
            <button
              type="button"
              onClick={desfazer}
              className={`pressionavel pointer-events-auto absolute ${atual ? "-bottom-3" : "bottom-12"} flex h-11 max-w-[92%] animate-subirSheet items-center gap-2 rounded-full bg-[var(--rv-toast)] pl-4 pr-4 text-sm font-semibold text-white shadow-modal`}
            >
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: COR_GESTO[ultima.tipo] }} aria-hidden />
              <span className="truncate">{ultima.tipo === "depois" ? "Ficou para depois" : ROTULO_GESTO[ultima.tipo]}</span>
              <span className="ml-1 flex shrink-0 items-center gap-1.5 border-l border-white/25 pl-3 font-bold">
                <Undo2 size={15} aria-hidden /> Desfazer
              </span>
            </button>
          )
        )}
      </div>

      {/* Botoes grandes. No celular sobra um respiro para o botao do timer, que
          sobe da barra de navegacao. */}
      {atual && (
        <div className="flex items-end justify-center gap-4 px-4 pb-7 pt-1 espacoso:pb-4">
          <BotaoAcao rotulo="Descartar" cor="#EC1313" grande onClick={() => setFolha("descartar")}>
            <X size={30} strokeWidth={2.6} aria-hidden />
          </BotaoAcao>
          <BotaoAcao rotulo="Depois" cor="#8790AB" onClick={() => pular()}>
            <Clock3 size={22} aria-hidden />
          </BotaoAcao>
          <BotaoAcao rotulo="Comentar" cor="#044B8C" onClick={() => setFolha("comentar")}>
            <MessageSquarePlus size={22} aria-hidden />
          </BotaoAcao>
          <BotaoAcao rotulo="Aprovar" cor="#16A34A" grande cheio onClick={() => decidir("aprovada", undefined)}>
            <Check size={32} strokeWidth={2.8} aria-hidden />
          </BotaoAcao>
        </div>
      )}

      {folha === "descartar" && atual && (
        <FolhaDescartar titulo={atual.titulo} onFechar={fecharFolha} onConfirmar={(motivo) => decidir("descartada", motivo)} />
      )}
      {folha === "comentar" && atual && (
        <FolhaComentar
          titulo={atual.titulo}
          onFechar={fecharFolha}
          onEnviar={(texto) => {
            onComentar(atual.id, texto);
            setFolha(null);
            setAviso("Comentário salvo");
          }}
        />
      )}
      {folha === "detalhes" && atual && (
        <FolhaDetalhes
          ideia={atual}
          onFechar={fecharFolha}
          onEditar={() => {
            setFolha(null);
            onAbrir(atual.id);
          }}
        />
      )}
    </div>
  );
}

// ----- Pecas -----

function Carimbo({ tipo, refEl }: { tipo: Gesto; refEl?: (el: HTMLSpanElement | null) => void }) {
  const lugar = tipo === "aprovada" ? "left-5 top-7" : tipo === "descartada" ? "right-5 top-7" : "inset-x-0 bottom-24 mx-auto w-fit";
  return (
    <span
      ref={refEl}
      aria-hidden
      className={`pointer-events-none absolute z-10 rounded-lg border-[3.5px] bg-[var(--rv-cartao)] px-3 py-1 text-[1.45rem] font-extrabold uppercase tracking-wider ${lugar}`}
      style={{
        color: COR_GESTO[tipo],
        borderColor: COR_GESTO[tipo],
        opacity: refEl ? 0 : 1,
        transform: `rotate(${tipo === "aprovada" ? -12 : tipo === "descartada" ? 12 : 0}deg)`,
      }}
    >
      {ROTULO_GESTO[tipo]}
    </span>
  );
}

/** O cartao que acabou de ser decidido, voando para fora por cima da pilha. */
function Fantasma({ ideia, tipo, de, para, onFim }: { ideia: Ideia; tipo: Gesto; de: Pose; para: Pose; onFim: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const fim = useRef(onFim);
  fim.current = onFim;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (semMovimento() || !el.animate) {
      fim.current();
      return;
    }
    const anim = el.animate([{ transform: transformar(de), opacity: 1 }, { transform: transformar(para), opacity: 0.6 }], {
      duration: 300,
      easing: "cubic-bezier(0.4, 0, 0.9, 0.6)",
      fill: "forwards",
    });
    anim.onfinish = () => fim.current();
    return () => anim.cancel();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div ref={ref} aria-hidden className="pointer-events-none absolute inset-x-0 bottom-5 top-0 z-[6] will-change-transform" style={{ transform: transformar(de) }}>
      <CartaoConteudo ideia={ideia}>
        <Carimbo tipo={tipo} />
      </CartaoConteudo>
    </div>
  );
}

function textoJanela(ideia: Ideia) {
  const j = resumoJanela(ideia);
  return j ? { ...j, texto: j.texto.replace(/^até/, "sai até") } : null;
}

function linksDe(ideia: Ideia): { titulo: string; url: string }[] {
  const lista = [...(ideia.referenciaUrl ? [{ titulo: "Referência", url: ideia.referenciaUrl }] : []), ...ideia.fontes.filter((f) => f.url)];
  return lista.filter((l, n) => lista.findIndex((x) => x.url === l.url) === n);
}

function Bolinhas({ valor, cor = "#FA611E" }: { valor: number; cor?: string }) {
  return (
    <span className="flex gap-[3px]" aria-hidden>
      {[1, 2, 3, 4, 5].map((n) => (
        <span key={n} className="h-[7px] w-[7px] rounded-full" style={{ backgroundColor: n <= valor ? cor : "var(--rv-trilho)" }} />
      ))}
    </span>
  );
}

/** A face do cartao: tudo o que da para ler sem abrir nada. */
function CartaoConteudo({
  ideia,
  apagado = false,
  onDetalhes,
  children,
}: {
  ideia: Ideia;
  apagado?: boolean; // cartas de tras: so a borda aparece
  onDetalhes?: () => void;
  children?: ReactNode;
}) {
  const marca = useMarcaDaIdeia()(ideia.marca);
  const janela = textoJanela(ideia);
  const links = linksDe(ideia);
  const falas = ideia.comentarios.filter((c) => c.tipo !== "decisao");
  const destaque = [...falas].reverse().find((c) => c.ia) ?? falas[falas.length - 1];
  return (
    <article className="relative flex h-full flex-col overflow-hidden rounded-[22px] border border-[color:var(--rv-borda)] bg-[var(--rv-cartao)] shadow-[0_10px_30px_-12px_rgba(0,41,82,0.35)]">
      <div className={`flex min-h-0 flex-1 flex-col px-5 pb-4 pt-5 ${apagado ? "opacity-60" : ""}`}>
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] font-bold uppercase tracking-wide">
          <span className="rounded-full px-2.5 py-1 text-white" style={{ backgroundColor: marca.cor }}>
            {marca.nome}
          </span>
          {ideia.formatos.map((f) => (
            <span key={f} className="text-[color:var(--rv-suave)]">
              {ROTULO_FORMATO[f] ?? f}
            </span>
          ))}
          {ideia.origem === "ia" && <SeloIA />}
        </div>

        <h2 className="mt-3 line-clamp-4 shrink-0 text-[1.55rem] font-bold leading-[1.14] text-[color:var(--rv-titulo)]">{ideia.titulo || "Sem título"}</h2>

        {janela && (
          <p
            className={`mt-2 flex shrink-0 items-center gap-1.5 text-[13px] font-semibold ${
              janela.alerta === "vencida" ? "text-marca-vermelho" : janela.alerta === "perto" ? "text-marca-laranja" : "text-[color:var(--rv-suave)]"
            }`}
          >
            <CalendarClock size={14} aria-hidden /> {janela.texto}
          </p>
        )}

        {/* O resumo ocupa o que sobrar; se nao couber, some num degrade (o toque abre tudo) */}
        <div className="relative mt-3 min-h-[2.5rem] flex-1 overflow-hidden [mask-image:linear-gradient(to_bottom,black_calc(100%-28px),transparent)]">
          <p className="whitespace-pre-line text-[1.05rem] leading-[1.5]">{ideia.resumo || "Ainda sem resumo."}</p>
        </div>

        {ideia.testeSeguidor && (
          <div className="mt-2 shrink-0 rounded-xl bg-[var(--rv-caixa)] px-3.5 py-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wide text-marca-laranja">O seguidor ganha o quê?</p>
            <p className="mt-0.5 line-clamp-2 text-[0.95rem] leading-snug">{ideia.testeSeguidor}</p>
          </div>
        )}

        <dl className="mt-3 grid shrink-0 grid-cols-4 gap-2">
          {CHAVES_NOTA.map((c) => (
            <div key={c} className="min-w-0">
              <dt className="truncate text-[11px] font-semibold text-[color:var(--rv-suave)]">{ROTULO_NOTA[c]}</dt>
              <dd className="mt-1" aria-label={`${ideia.notas[c]} de 5`}>
                <Bolinhas valor={ideia.notas[c]} cor={c === "esforco" ? "#3B82C4" : undefined} />
              </dd>
            </div>
          ))}
        </dl>

        {(links.length > 0 || destaque) && (
          <div className="mt-3 flex shrink-0 items-center gap-2 border-t border-[color:var(--rv-borda)] pt-2.5">
            {links.length > 0 && (
              <a
                href={links[0].url}
                target="_blank"
                rel="noreferrer"
                tabIndex={apagado ? -1 : undefined}
                className="pressionavel flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full bg-[var(--rv-chip)] px-3.5 text-[13px] font-bold text-[color:var(--rv-link)]"
              >
                <ExternalLink size={15} aria-hidden /> Referência{links.length > 1 ? ` (${links.length})` : ""}
              </a>
            )}
            {destaque && (
              <button
                type="button"
                onClick={onDetalhes}
                tabIndex={apagado ? -1 : undefined}
                className="flex min-h-[40px] min-w-0 flex-1 items-center gap-2 text-left text-[13px] text-[color:var(--rv-suave)]"
              >
                {destaque.ia && <SeloIA />}
                <span className="min-w-0 flex-1 truncate">{destaque.texto}</span>
                <span className="flex shrink-0 items-center font-bold text-[color:var(--rv-link)]">
                  {falas.length} <ChevronRight size={15} aria-hidden />
                </span>
              </button>
            )}
          </div>
        )}
      </div>
      {children}
    </article>
  );
}

function BotaoAcao({
  rotulo,
  cor,
  grande = false,
  cheio = false,
  onClick,
  children,
}: {
  rotulo: string;
  cor: string;
  grande?: boolean;
  cheio?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} className="pressionavel group flex flex-col items-center gap-1 outline-none">
      <span
        className={`flex items-center justify-center rounded-full border-2 shadow-card transition-shadow group-focus-visible:ring-2 group-focus-visible:ring-marca-laranja ${
          grande ? "h-[68px] w-[68px]" : "h-[52px] w-[52px]"
        }`}
        style={cheio ? { backgroundColor: cor, borderColor: cor, color: "#fff" } : { backgroundColor: "var(--rv-cartao)", borderColor: `${cor}66`, color: cor }}
      >
        {children}
      </span>
      <span className="text-[11px] font-semibold text-[color:var(--rv-suave)]">{rotulo}</span>
    </button>
  );
}

function Fim({
  pendentes,
  depois,
  contagem,
  onRever,
  onVerAprovadas,
}: {
  pendentes: number;
  depois: number;
  contagem: { aprovadas: number; descartadas: number };
  onRever: () => void;
  onVerAprovadas: () => void;
}) {
  const fez = contagem.aprovadas + contagem.descartadas + depois > 0;
  const confetes = ["#FA611E", "#16A34A", "#044B8C", "#FA611E", "#F5B301", "#16A34A", "#044B8C", "#F5B301"];
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-5 pb-10 text-center">
      <span className="relative flex h-20 w-20 items-center justify-center rounded-full bg-marca-laranja/15 text-marca-laranja motion-safe:animate-checkPop">
        <PartyPopper size={36} aria-hidden />
        {fez &&
          confetes.map((cor, n) => (
            <span
              key={n}
              aria-hidden
              className="rv-confete absolute h-2 w-2 rounded-[2px]"
              style={{ backgroundColor: cor, ["--rv-angulo" as string]: `${n * 45}deg`, animationDelay: `${n * 35}ms` }}
            />
          ))}
      </span>
      <p className="text-2xl font-bold text-[color:var(--rv-titulo)]">
        {pendentes === 0 ? (fez ? "Tudo avaliado!" : "Nada esperando decisão") : "Você passou por todas"}
      </p>
      {fez ? (
        <div className="mt-1 grid w-full max-w-xs grid-cols-3 gap-2">
          {(
            [
              ["Aprovadas", contagem.aprovadas, "#16A34A"],
              ["Descartadas", contagem.descartadas, "#EC1313"],
              ["Depois", depois, "#8790AB"],
            ] as const
          ).map(([rotulo, n, cor]) => (
            <div key={rotulo} className="rounded-2xl bg-[var(--rv-cartao)] px-2 py-3 shadow-card">
              <p className="text-2xl font-bold tabular-nums" style={{ color: cor }}>
                {n}
              </p>
              <p className="text-[11px] font-semibold text-[color:var(--rv-suave)]">{rotulo}</p>
            </div>
          ))}
        </div>
      ) : (
        <p className="max-w-xs text-sm text-[color:var(--rv-suave)]">Quando chegarem ideias novas, elas aparecem aqui para aprovar ou descartar.</p>
      )}
      <div className="mt-3 flex w-full max-w-xs flex-col gap-2">
        {depois > 0 && (
          <button type="button" onClick={onRever} className="pressionavel min-h-[52px] rounded-full bg-marca-laranja px-5 text-base font-bold text-white">
            Rever as {depois} de depois
          </button>
        )}
        <button
          type="button"
          onClick={onVerAprovadas}
          className={`pressionavel min-h-[52px] rounded-full px-5 text-base font-bold ${
            depois > 0 ? "bg-[var(--rv-chip)] text-[color:var(--rv-titulo)]" : "bg-marca-verde text-white"
          }`}
        >
          Ver as aprovadas
        </button>
      </div>
    </div>
  );
}

// ----- Folhas que sobem de baixo -----

/** Quanto o teclado do celular cobre a tela (para a folha subir junto com ele). */
function useAlturaTeclado() {
  const [altura, setAltura] = useState(0);
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const medir = () => setAltura(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)));
    medir();
    vv.addEventListener("resize", medir);
    vv.addEventListener("scroll", medir);
    return () => {
      vv.removeEventListener("resize", medir);
      vv.removeEventListener("scroll", medir);
    };
  }, []);
  return altura;
}

function Folha({ rotulo, onFechar, children }: { rotulo: string; onFechar: () => void; children: ReactNode }) {
  const teclado = useAlturaTeclado();
  useEffect(() => {
    const aoTeclar = (e: KeyboardEvent) => {
      if (e.key === "Escape") onFechar();
    };
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [onFechar]);
  return (
    <div className="fixed inset-0 z-[70] flex select-text items-end justify-center" role="dialog" aria-modal="true" aria-label={rotulo}>
      <button type="button" aria-label="Fechar" onClick={onFechar} className="absolute inset-0 animate-fadeIn cursor-default bg-black/50" />
      <div
        className="relative max-h-[86dvh] w-full max-w-xl overflow-y-auto overscroll-contain rounded-t-[24px] bg-[var(--rv-cartao)] px-5 pt-2.5 shadow-modal motion-safe:animate-folhaSobe"
        style={{ marginBottom: teclado, paddingBottom: teclado > 0 ? 16 : "max(1.25rem, env(safe-area-inset-bottom))" }}
      >
        <span className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-[var(--rv-trilho)]" aria-hidden />
        {children}
      </div>
    </div>
  );
}

// 16px nos campos: abaixo disso o Safari do iPhone da zoom ao focar.
const CAMPO_FOLHA =
  "w-full rounded-2xl border border-[color:var(--rv-borda)] bg-[var(--rv-caixa)] px-4 py-3 text-base text-[color:var(--rv-texto)] outline-none placeholder:text-[color:var(--rv-suave)] focus-visible:border-marca-laranja focus-visible:ring-2 focus-visible:ring-marca-laranja/40";

function FolhaDescartar({ titulo, onFechar, onConfirmar }: { titulo: string; onFechar: () => void; onConfirmar: (motivo: string) => void }) {
  const [texto, setTexto] = useState("");
  return (
    <Folha rotulo="Motivo do descarte" onFechar={onFechar}>
      <p className="text-lg font-bold text-[color:var(--rv-titulo)]">Por que descartar?</p>
      <p className="mt-0.5 line-clamp-1 text-sm text-[color:var(--rv-suave)]">{titulo}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        {MOTIVOS.map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => onConfirmar(m)}
            className="pressionavel min-h-[46px] rounded-full border-2 border-marca-vermelho/40 px-4 text-[15px] font-semibold text-marca-vermelho"
          >
            {m}
          </button>
        ))}
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (texto.trim()) onConfirmar(texto.trim());
        }}
      >
        <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Ou escreva o motivo" aria-label="Outro motivo" maxLength={200} enterKeyHint="done" className={CAMPO_FOLHA} />
        <button type="submit" disabled={!texto.trim()} className="pressionavel min-h-[50px] shrink-0 rounded-2xl bg-marca-vermelho px-4 text-base font-bold text-white disabled:opacity-40">
          Descartar
        </button>
      </form>
      <p className="mt-2.5 text-xs text-[color:var(--rv-suave)]">O motivo vira regra: a IA não sugere esse tema de novo.</p>
    </Folha>
  );
}

interface Reconhecedor {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function FolhaComentar({ titulo, onFechar, onEnviar }: { titulo: string; onFechar: () => void; onEnviar: (texto: string) => void }) {
  const [texto, setTexto] = useState("");
  const [ouvindo, setOuvindo] = useState(false);
  const [temVoz, setTemVoz] = useState(false);
  const rec = useRef<Reconhecedor | null>(null);
  const base = useRef("");
  const campo = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const w = window as unknown as Record<string, unknown>;
    setTemVoz(Boolean(w.SpeechRecognition ?? w.webkitSpeechRecognition));
    campo.current?.focus();
    return () => rec.current?.stop();
  }, []);

  function alternarVoz() {
    if (ouvindo) {
      rec.current?.stop();
      return;
    }
    const w = window as unknown as Record<string, new () => Reconhecedor>;
    const Classe = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Classe) return;
    const r = new Classe();
    r.lang = "pt-BR";
    r.interimResults = true;
    r.continuous = false;
    base.current = texto.trim();
    r.onresult = (e) => {
      const dito = Array.from(e.results)
        .map((res) => res[0].transcript)
        .join(" ");
      setTexto([base.current, dito.trim()].filter(Boolean).join(" "));
    };
    r.onend = () => setOuvindo(false);
    r.onerror = () => setOuvindo(false);
    rec.current = r;
    try {
      r.start();
      setOuvindo(true);
    } catch {
      setOuvindo(false);
    }
  }

  return (
    <Folha rotulo="Comentar" onFechar={onFechar}>
      <p className="text-lg font-bold text-[color:var(--rv-titulo)]">Comentário rápido</p>
      <p className="mt-0.5 line-clamp-1 text-sm text-[color:var(--rv-suave)]">{titulo}</p>
      <form
        className="mt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (texto.trim()) onEnviar(texto.trim());
        }}
      >
        <textarea
          ref={campo}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          rows={3}
          placeholder="Ex.: boa, mas faz em reels"
          aria-label="Comentário"
          className={`${CAMPO_FOLHA} resize-none`}
        />
        <div className="mt-2.5 flex items-center gap-2">
          {temVoz && (
            <button
              type="button"
              onClick={alternarVoz}
              aria-pressed={ouvindo}
              className={`pressionavel flex min-h-[50px] items-center gap-2 rounded-2xl px-4 text-[15px] font-bold ${
                ouvindo ? "bg-marca-vermelho text-white" : "bg-[var(--rv-chip)] text-[color:var(--rv-titulo)]"
              }`}
            >
              <Mic size={19} className={ouvindo ? "animate-pulse" : ""} aria-hidden /> {ouvindo ? "Ouvindo..." : "Ditar"}
            </button>
          )}
          <button type="submit" disabled={!texto.trim()} className="pressionavel min-h-[50px] flex-1 rounded-2xl bg-marca-laranja px-4 text-base font-bold text-white disabled:opacity-40">
            Salvar comentário
          </button>
        </div>
      </form>
    </Folha>
  );
}

function FolhaDetalhes({ ideia, onFechar, onEditar }: { ideia: Ideia; onFechar: () => void; onEditar: () => void }) {
  const marca = useMarcaDaIdeia()(ideia.marca);
  const janela = textoJanela(ideia);
  const links = linksDe(ideia);
  const falas = [...ideia.comentarios].reverse();
  return (
    <Folha rotulo={`Ideia: ${ideia.titulo}`} onFechar={onFechar}>
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12px] font-bold uppercase tracking-wide">
        <span style={{ color: marca.cor }}>{marca.nome}</span>
        {ideia.formatos.map((f) => (
          <span key={f} className="text-[color:var(--rv-suave)]">
            {ROTULO_FORMATO[f] ?? f}
          </span>
        ))}
        {[ideia.tema, ideia.pilar ? ROTULO_PILAR[ideia.pilar] : ""].filter(Boolean).map((t) => (
          <span key={t} className="text-[color:var(--rv-suave)]">
            {t}
          </span>
        ))}
      </div>
      <h2 className="mt-2 text-xl font-bold leading-tight text-[color:var(--rv-titulo)]">{ideia.titulo || "Sem título"}</h2>
      {janela && (
        <p className="mt-1.5 flex items-center gap-1.5 text-[13px] font-semibold text-[color:var(--rv-suave)]">
          <CalendarClock size={14} aria-hidden /> {janela.texto}
        </p>
      )}
      {ideia.resumo && <p className="mt-3 whitespace-pre-line text-base leading-relaxed">{ideia.resumo}</p>}
      {ideia.testeSeguidor && (
        <div className="mt-3 rounded-xl bg-[var(--rv-caixa)] px-3.5 py-2.5">
          <p className="text-[11px] font-bold uppercase tracking-wide text-marca-laranja">O seguidor ganha o quê?</p>
          <p className="mt-0.5 text-[0.95rem] leading-snug">{ideia.testeSeguidor}</p>
        </div>
      )}
      {links.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {links.map((l) => (
            <li key={l.url}>
              <a href={l.url} target="_blank" rel="noreferrer" className="flex min-h-[44px] items-center gap-2 rounded-xl bg-[var(--rv-chip)] px-3.5 text-[15px] font-semibold text-[color:var(--rv-link)]">
                <ExternalLink size={16} className="shrink-0" aria-hidden />
                <span className="truncate">{l.titulo || l.url}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
      {falas.length > 0 && (
        <>
          <p className="mt-4 text-[11px] font-bold uppercase tracking-wide text-[color:var(--rv-suave)]">Comentários</p>
          <ul className="mt-1.5 space-y-2.5">
            {falas.map((c) => (
              <li key={c.id} className="text-[15px] leading-snug">
                <span className="mr-1.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[color:var(--rv-suave)]">{c.ia ? <SeloIA /> : c.autor.split("@")[0]}</span>
                {c.texto}
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onEditar} className="pressionavel min-h-[50px] flex-1 rounded-2xl bg-[var(--rv-chip)] text-[15px] font-bold text-[color:var(--rv-titulo)]">
          Abrir e editar
        </button>
        <button type="button" onClick={onFechar} className="pressionavel min-h-[50px] flex-1 rounded-2xl bg-marca-azulEscuro text-[15px] font-bold text-white">
          Voltar
        </button>
      </div>
    </Folha>
  );
}
