/**
 * Login do MCP do Kando (rode uma vez no terminal):  node mcp/entrar.ts
 *
 * - Descobre sozinho a URL e a chave publica do Supabase no site do Kando (as
 *   mesmas que o navegador ja recebe), ou usa KANDO_SUPABASE_URL/KANDO_SUPABASE_CHAVE.
 * - Pede e-mail e senha (a senha nao aparece na tela e nao e guardada).
 * - Cria uma sessao para cada cliente (Claude Code, Hermes...) e escolhe a
 *   organizacao padrao.
 */

import { createInterface } from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { createClient } from "@supabase/supabase-js";
import { armazenamentoDeSessao, lerConfig, salvarConfig, PASTA, type ConfigKando } from "./config.ts";

const APP_URL = process.env.KANDO_APP_URL ?? "https://kando-tan.vercel.app";
// Um login por cliente (ver config.ts). Passe outros nomes como argumentos se quiser.
const PERFIS = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ["claude-code", "hermes"];

/** Le a URL e a chave publica do Supabase nos scripts do proprio site do Kando. */
async function descobrirSupabase(): Promise<{ url: string; chave: string }> {
  if (process.env.KANDO_SUPABASE_URL && process.env.KANDO_SUPABASE_CHAVE) {
    return { url: process.env.KANDO_SUPABASE_URL, chave: process.env.KANDO_SUPABASE_CHAVE };
  }
  const html = await (await fetch(`${APP_URL}/login`)).text();
  const scripts = [...new Set(html.match(/\/_next\/static\/chunks\/[^"']+\.js/g) ?? [])];
  let url = "";
  let chave = "";
  for (const s of scripts) {
    const js = await (await fetch(APP_URL + s)).text();
    url ||= js.match(/https:\/\/[a-z0-9]+\.supabase\.co/)?.[0] ?? "";
    chave ||= js.match(/sb_publishable_[A-Za-z0-9_-]+/)?.[0] ?? anonDoJs(js);
    if (url && chave) break;
  }
  if (!url || !chave) throw new Error("Nao achei a URL/chave do Supabase no site. Defina KANDO_SUPABASE_URL e KANDO_SUPABASE_CHAVE.");
  return { url, chave };
}

/** Chave anon no formato antigo (JWT com role "anon"). */
function anonDoJs(js: string): string {
  for (const jwt of js.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) ?? []) {
    try {
      const corpo = JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")) as { role?: string };
      if (corpo.role === "anon") return jwt;
    } catch {
      // nao era um JWT valido
    }
  }
  return "";
}

/** Pergunta sem mostrar o que e digitado (para a senha). */
async function perguntarOculto(pergunta: string): Promise<string> {
  stdout.write(pergunta);
  return new Promise((resolve) => {
    let valor = "";
    stdin.setRawMode?.(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const aoTeclar = (tecla: string) => {
      for (const c of tecla) {
        if (c === "\r" || c === "\n") {
          stdin.setRawMode?.(false);
          stdin.pause();
          stdin.off("data", aoTeclar);
          stdout.write("\n");
          resolve(valor);
          return;
        }
        if (c === "\u0003") process.exit(1); // Ctrl+C
        if (c === "\u007f" || c === "\b") valor = valor.slice(0, -1);
        else valor += c;
      }
    };
    stdin.on("data", aoTeclar);
  });
}

async function principal() {
  console.log("\nLogin do Kando para o Claude e o Hermes\n");
  const { url, chave } = await descobrirSupabase();
  console.log(`Supabase: ${url}`);

  const rl = createInterface({ input: stdin, output: stdout });
  const email = (await rl.question("E-mail do Kando: ")).trim();
  rl.close();
  const senha = await perguntarOculto("Senha (nao aparece): ");

  let organizacoes: { id: string; nome: string }[] = [];
  for (const perfil of PERFIS) {
    const armazenamento = armazenamentoDeSessao(perfil);
    const sb = createClient(url, chave, {
      auth: { storage: armazenamento, persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const { data: login, error } = await sb.auth.signInWithPassword({ email, password: senha });
    if (error) {
      console.error(`\nNao deu para entrar: ${error.message}`);
      process.exit(1);
    }
    if (organizacoes.length === 0) {
      // So as minhas linhas: o RLS tambem mostra os colegas das minhas organizacoes.
      const { data } = await sb.from("org_members").select("organizations(id, nome)").eq("user_id", login.user.id);
      organizacoes = ((data ?? []) as unknown as { organizations: { id: string; nome: string } | null }[])
        .map((l) => l.organizations)
        .filter((o): o is { id: string; nome: string } => Boolean(o));
    }
    console.log(`  sessao "${perfil}" criada`);
  }

  let organizacaoPadrao = lerConfig()?.organizacaoPadrao;
  if (organizacoes.length > 1) {
    console.log("\nSuas organizacoes:");
    organizacoes.forEach((o, i) => console.log(`  ${i + 1}. ${o.nome}`));
    const rl2 = createInterface({ input: stdin, output: stdout });
    const n = Number((await rl2.question("Qual usar por padrao? (numero) ")).trim());
    rl2.close();
    organizacaoPadrao = organizacoes[n - 1]?.id ?? organizacoes[0].id;
  } else if (organizacoes.length === 1) {
    organizacaoPadrao = organizacoes[0].id;
  }

  const config: ConfigKando = { supabaseUrl: url, chavePublica: chave, appUrl: APP_URL, organizacaoPadrao };
  salvarConfig(config);
  const nomePadrao = organizacoes.find((o) => o.id === organizacaoPadrao)?.nome ?? "-";
  console.log(`\nPronto. Organizacao padrao: ${nomePadrao}. Arquivos em ${PASTA}`);
  console.log("Reinicie o Claude Code e o Hermes para eles carregarem o Kando.\n");
}

principal().catch((e: unknown) => {
  console.error("\nErro:", e instanceof Error ? e.message : e);
  process.exit(1);
});
