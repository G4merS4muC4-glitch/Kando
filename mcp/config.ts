/**
 * Configuracao local do MCP do Kando (fora do repositorio, na pasta do usuario):
 *
 *   ~/.kando-mcp/config.json          URL e chave publica do Supabase, organizacao padrao
 *   ~/.kando-mcp/sessao-<perfil>.json sessao de login (um arquivo por cliente)
 *
 * Cada cliente (Claude Code, Hermes...) usa o seu proprio perfil de sessao: o
 * Supabase troca o "refresh token" a cada renovacao, e dois programas dividindo
 * o mesmo token acabariam derrubando o login um do outro. A senha nunca e
 * guardada: so o token de sessao, que da para revogar saindo da conta.
 */

import { mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export const PASTA = join(homedir(), ".kando-mcp");
const ARQ_CONFIG = join(PASTA, "config.json");

export interface ConfigKando {
  supabaseUrl: string;
  chavePublica: string; // chave anon/publishable (a mesma que vai no site; o RLS protege os dados)
  appUrl: string; // endereco do Kando (para links)
  organizacaoPadrao?: string; // id da organizacao usada quando o pedido nao diz qual
}

export function lerConfig(): ConfigKando | null {
  try {
    const c = JSON.parse(readFileSync(ARQ_CONFIG, "utf8")) as ConfigKando;
    return c.supabaseUrl && c.chavePublica ? c : null;
  } catch {
    return null;
  }
}

export function salvarConfig(c: ConfigKando): void {
  mkdirSync(PASTA, { recursive: true });
  writeFileSync(ARQ_CONFIG, JSON.stringify(c, null, 2), "utf8");
}

/**
 * Armazenamento da sessao do Supabase num arquivo (o supabase-js pede um
 * "storage" com getItem/setItem/removeItem). Le o arquivo a cada acesso, para
 * pegar a renovacao feita por outro processo do mesmo perfil.
 */
export function armazenamentoDeSessao(perfil: string) {
  const arquivo = join(PASTA, `sessao-${perfil.replace(/[^a-z0-9_-]/gi, "")}.json`);
  const ler = (): Record<string, string> => {
    try {
      return JSON.parse(readFileSync(arquivo, "utf8")) as Record<string, string>;
    } catch {
      return {};
    }
  };
  return {
    arquivo,
    existe: () => existsSync(arquivo),
    apagar: () => rmSync(arquivo, { force: true }),
    getItem: (chave: string): string | null => ler()[chave] ?? null,
    setItem: (chave: string, valor: string): void => {
      mkdirSync(PASTA, { recursive: true });
      writeFileSync(arquivo, JSON.stringify({ ...ler(), [chave]: valor }), "utf8");
    },
    removeItem: (chave: string): void => {
      const dados = ler();
      delete dados[chave];
      writeFileSync(arquivo, JSON.stringify(dados), "utf8");
    },
  };
}
