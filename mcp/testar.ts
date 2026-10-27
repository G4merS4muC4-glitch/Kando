/**
 * Teste rapido do MCP do Kando (so leitura):  node mcp/testar.ts [perfil]
 *
 * Liga o servidor como o Claude/Hermes ligam (stdio), lista as ferramentas e
 * chama as de consulta. Serve para conferir o login e a conexao.
 */

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const perfil = process.argv[2] ?? "claude-code";
const aqui = dirname(fileURLToPath(import.meta.url));

const transporte = new StdioClientTransport({
  command: process.execPath,
  args: [join(aqui, "servidor.ts"), "--perfil", perfil],
});
const cliente = new Client({ name: "teste-kando", version: "1.0.0" });
await cliente.connect(transporte);

const { tools } = await cliente.listTools();
console.log(`Ferramentas (${tools.length}): ${tools.map((t) => t.name).join(", ")}\n`);

for (const nome of ["listar_organizacoes", "listar_campanhas", "prazos", "status_timer", "resumo_horas"]) {
  const r = await cliente.callTool({ name: nome, arguments: {} });
  const texto = (r.content as { type: string; text?: string }[]).map((c) => c.text ?? "").join("\n");
  console.log(`== ${nome}${r.isError ? " (erro)" : ""}\n${texto.slice(0, 1200)}\n`);
}

await cliente.close();
