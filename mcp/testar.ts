/**
 * Teste rapido do MCP do Kando:  node mcp/testar.ts [perfil] [--ideias]
 *
 * 1) Regras do Mapa de Ideias, em memoria (sem rede): criar, avaliar, ligar,
 *    descartar, vetos e virar card sem duplicar.
 * 2) Liga o servidor como o Claude/Hermes ligam (stdio), lista as ferramentas e
 *    chama as de consulta. Serve para conferir o login e a conexao.
 * 3) Com --ideias: um ciclo de escrita de verdade no Mapa de Ideias da
 *    organizacao padrao, que NAO deixa rastro: cria 2 ideias de teste, edita,
 *    comenta, liga, desliga e exclui as duas. (Avaliar, descartar e virar card
 *    nao entram aqui porque nao tem volta: ideia avaliada ou descartada nao se
 *    apaga. Essas regras sao conferidas no passo 1.)
 */

import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import type { Board } from "../lib/types.ts";
import {
  cardDaIdeia,
  cardExistenteDaIdeia,
  campanhaPadraoDaIdeia,
  comentar,
  docVazio,
  excluirIdeia,
  filtrarIdeias,
  ligar,
  mudarStatus,
  novaIdeia,
  ordenarIdeias,
  sugerirCombinacoes,
  vetos,
  vincularCard,
} from "../lib/ideias.ts";

const args = process.argv.slice(2);
const comEscrita = args.includes("--ideias");
const perfil = args.find((a) => !a.startsWith("--")) ?? "claude-code";
const aqui = dirname(fileURLToPath(import.meta.url));

// ----- 1) Regras em memoria -----
{
  const IA = { nome: "Claude", ia: true };
  const SAMUEL = { nome: "samuel" };
  const doc = docVazio();
  const hoje = "2026-12-14";
  const a = novaIdeia({ titulo: "5 sinais de que seu backup não funciona", marca: "brusoft", formatos: ["carrossel"], tema: "Backup", pilar: "utilitario", resumo: "Lista prática." }, "Claude");
  const b = novaIdeia({ titulo: "Backup em nuvem ou local?", marca: "brusoft", formatos: ["reels"], tema: "backup", notas: { forca: 5 } }, "Claude");
  const c = novaIdeia({ titulo: "Mensagem de Natal para clientes", marca: "evotalks", tema: "Datas", janela: { de: "2026-12-10", ate: "2026-12-24" } }, "Claude");
  doc.ideias.push(a, b, c);

  // Ordem padrao: janela perto do fim primeiro, depois forca.
  assert.deepEqual(ordenarIdeias(doc.ideias, hoje).map((i) => i.id), [c.id, b.id, a.id]);
  // Filtro por marca e por tema (sem acento/caixa).
  assert.equal(filtrarIdeias(doc.ideias, { marca: "brusoft", tema: "BACKUP" }).length, 2);
  // Combinacoes: mesmo tema, mesma marca, ainda sem ligacao.
  assert.equal(sugerirCombinacoes(doc).length, 1);
  ligar(doc, a.id, b.id, "combina", "viram um carrossel só");
  ligar(doc, b.id, a.id, "sequencia"); // mesmo par: atualiza, nao duplica
  assert.equal(doc.ligacoes.length, 1);
  assert.equal(doc.ligacoes[0].tipo, "sequencia");
  assert.equal(sugerirCombinacoes(doc).length, 0);
  // Comentario so acrescenta e marca a IA.
  comentar(a, "Gancho forte, mas o título promete demais.", "critica", IA);
  assert.equal(a.comentarios.at(-1)?.ia, true);
  // Descartar exige motivo; descartada nao volta pela IA, so pelo humano.
  assert.throws(() => mudarStatus(c, "descartada", IA), /motivo/);
  mudarStatus(c, "descartada", IA, { motivo: "já fizemos em 2025" });
  assert.equal(vetos(doc)[0].motivoDescarte, "já fizemos em 2025");
  assert.throws(() => mudarStatus(c, "nova", IA), /descartada/);
  assert.equal(mudarStatus(c, "em_analise", SAMUEL), true);
  // So ideia "nova" se apaga.
  assert.throws(() => excluirIdeia(doc, c.id), /Nova/);
  // Virar card: copia titulo, tipo, briefing; nao duplica.
  const board: Board = {
    campanhas: [
      { id: "bim", nome: "Bimestral", marca: "brusoft", tipo: "bimestral", criadoEm: "", atualizadoEm: "" },
      { id: "geral", nome: "Conteúdo Geral", marca: "brusoft", tipo: "geral", criadoEm: "", atualizadoEm: "" },
    ],
    cards: [],
  };
  assert.equal(campanhaPadraoDaIdeia(board, a)?.id, "geral");
  assert.throws(() => mudarStatus(a, "virou_card", SAMUEL), /card/);
  const card = cardDaIdeia(a, { campanhaId: "geral", etapa: "ideias" }, hoje);
  board.cards.push(card);
  vincularCard(a, card.id, IA);
  assert.equal(a.status, "virou_card");
  assert.equal(card.tipo, "carrossel");
  assert.equal(card.ideiaId, a.id);
  assert.match(card.briefing, /Lista prática/);
  assert.equal(cardExistenteDaIdeia(board, a)?.id, card.id); // 2o clique acha o mesmo card
  console.log("Regras do Mapa de Ideias (em memória): ok\n");
}

// ----- 2) Servidor: ferramentas e consultas -----
const transporte = new StdioClientTransport({
  command: process.execPath,
  args: [join(aqui, "servidor.ts"), "--perfil", perfil],
});
const cliente = new Client({ name: "teste-kando", version: "1.0.0" });
await cliente.connect(transporte);

async function chamar(nome: string, argumentos: Record<string, unknown> = {}): Promise<{ texto: string; erro: boolean }> {
  const r = await cliente.callTool({ name: nome, arguments: argumentos });
  const texto = (r.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("\n");
  console.log(`== ${nome}${r.isError ? " (erro)" : ""}\n${texto.slice(0, 1200)}\n`);
  return { texto, erro: Boolean(r.isError) };
}

const { tools } = await cliente.listTools();
console.log(`Ferramentas (${tools.length}): ${tools.map((t) => t.name).join(", ")}\n`);

for (const nome of ["listar_organizacoes", "listar_campanhas", "prazos", "status_timer", "resumo_horas", "listar_ideias", "vetos", "sugerir_combinacoes"]) {
  await chamar(nome);
}

// ----- 3) Ciclo de escrita sem rastro (so com --ideias) -----
if (comEscrita) {
  const sufixo = Date.now().toString(36);
  const t1 = `[TESTE MCP ${sufixo}] ideia A`;
  const t2 = `[TESTE MCP ${sufixo}] ideia B`;
  let falhou = false;
  // `recusa`: o passo confere uma regra, entao o certo e a ferramenta responder com erro.
  const passo = async (nome: string, argumentos: Record<string, unknown>, espera: RegExp, recusa = false) => {
    const r = await chamar(nome, argumentos);
    if (r.erro !== recusa || !espera.test(r.texto)) {
      falhou = true;
      console.error(`FALHOU: ${nome} deveria ${recusa ? "recusar com" : "responder"} ${espera}`);
    }
  };
  try {
    await passo("criar_ideias", { ideias: [{ titulo: t1, resumo: "Teste automático.", formatos: ["post"] }, { titulo: t2, pilar: "humor" }] }, /2 ideia\(s\) criada/);
    await passo("criar_ideias", { ideias: [{ titulo: t1 }] }, /já existe/); // nao duplica
    await passo("editar_ideia", { ideia: t1, pilar: "humor", notas: { forca: 5 }, janelaAte: "2099-01-01" }, /atualizada/);
    await passo("comentar_ideia", { ideia: t1, texto: "Comentário de teste.", tipo: "critica" }, /registrado/);
    await passo("mudar_status_ideia", { ideia: t2, status: "descartada" }, /motivo/i, true); // sem motivo: recusa
    await passo("sugerir_combinacoes", {}, /TESTE MCP/);
    await passo("ligar_ideias", { de: t1, para: t2, tipo: "combina", nota: "teste" }, /Ligadas/);
    await passo("ver_ideia", { ideia: t1 }, /Ligações[\s\S]*Comentários/);
    await passo("desligar_ideias", { de: t1, para: t2 }, /removida/);
  } finally {
    // Sempre limpa, mesmo se um passo falhar no meio.
    await passo("excluir_ideia", { ideia: t1 }, /excluída/);
    await passo("excluir_ideia", { ideia: t2 }, /excluída/);
  }
  console.log(falhou ? "Ciclo de escrita das ideias: FALHOU (veja acima)" : "Ciclo de escrita das ideias: ok (as 2 ideias de teste foram excluídas)");
  if (falhou) process.exitCode = 1;
}

await cliente.close();
