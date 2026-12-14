/**
 * Ideias de exemplo do Mapa de Ideias, SO para o modo local (sem Supabase),
 * igual ao quadro de exemplo de lib/seed.ts. Servem para ver a tela cheia:
 * todos os status, notas, janelas, fontes, comentarios da IA e ligacoes.
 * No modo Supabase nada disto e usado: a organizacao comeca sem ideias.
 */

import type { ComentarioIdeia, Ideia, IdeiasDoc, NotaIdeia } from "./types";

/** Dia a `n` dias de hoje, em yyyy-mm-dd (as janelas acompanham a data de quem abre). */
function dia(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const dois = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
}

/** Momento a `n` dias atras, em ISO. */
function ha(n: number, hora = 10): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(hora, 15, 0, 0);
  return d.toISOString();
}

const EU = "samuel";

const ia = (id: string, tipo: ComentarioIdeia["tipo"], texto: string, dias: number): ComentarioIdeia => ({
  id,
  autor: "Claude",
  ia: true,
  tipo,
  texto,
  em: ha(dias, 9),
});
const eu = (id: string, tipo: ComentarioIdeia["tipo"], texto: string, dias: number): ComentarioIdeia => ({
  id,
  autor: EU,
  tipo,
  texto,
  em: ha(dias, 14),
});
const notas = (forca: NotaIdeia, democratico: NotaIdeia, esforco: NotaIdeia, urgencia: NotaIdeia) => ({
  forca,
  democratico,
  esforco,
  urgencia,
});

export function ideiasDeExemplo(): IdeiasDoc {
  const ideias: Ideia[] = [
    {
      id: "ex-01",
      titulo: "5 sinais de que seu backup não funciona",
      marca: "brusoft",
      formatos: ["carrossel", "reels"],
      tema: "Backup",
      pilar: "utilitario",
      status: "nova",
      resumo:
        "Checklist de 5 sinais práticos de que o backup da empresa está quebrado: nunca foi restaurado, fica no mesmo prédio, depende de uma pessoa só.\nO dono sai sabendo o que conferir hoje, sem precisar do TI.",
      fontes: [
        { titulo: "Veeam Data Protection Trends 2026", url: "https://www.veeam.com/data-protection-trends-report" },
        { titulo: "Regra 3-2-1 de backup (CISA)", url: "https://www.cisa.gov/audiences/small-and-medium-businesses" },
      ],
      notas: notas(5, 4, 2, 3),
      testeSeguidor: "Sim: ele ganha uma lista para conferir em 5 minutos.",
      comentarios: [
        ia("ex-01-c1", "critica", "Gancho forte e utilitário. Risco: virar lista genérica. Cada sinal precisa de um exemplo de empresa pequena.", 3),
        ia("ex-01-c2", "sugestao", "Fechar com o teste de restauração: “escolha um arquivo e tente recuperar agora”.", 3),
      ],
      origem: "ia",
      posicao: { x: 120, y: 110 },
      criadoPor: "Claude",
      criadoEm: ha(3),
      atualizadoEm: ha(3),
    },
    {
      id: "ex-02",
      titulo: "Backup em nuvem ou local? A conta que ninguém faz",
      marca: "brusoft",
      formatos: ["reels"],
      tema: "Backup",
      pilar: "utilitario",
      status: "em_analise",
      resumo:
        "Compara o custo de um dia parado com o custo mensal dos dois tipos de backup.\nO seguidor entende que a pergunta certa é quanto tempo a empresa aguenta ficar sem os dados.",
      fontes: [{ titulo: "Custo de inatividade para PMEs (Datto)", url: "https://www.datto.com/resources" }],
      notas: notas(4, 4, 3, 2),
      testeSeguidor: "Sim: ele aprende a fazer a conta do dia parado.",
      comentarios: [
        ia("ex-02-c1", "critica", "Avaliação (força 4, democrático 4, esforço 3, urgência 2): boa, mas precisa de um número real para a conta não ficar abstrata.", 2),
        eu("ex-02-c2", "nota", "Dá para usar o caso do cliente do escritório contábil, sem citar o nome.", 1),
      ],
      origem: "ia",
      posicao: { x: 360, y: 90 },
      criadoPor: "Claude",
      criadoEm: ha(4),
      atualizadoEm: ha(1),
    },
    {
      id: "ex-03",
      titulo: "Sem backup, não tem volta",
      marca: "brusoft",
      formatos: ["reels"],
      tema: "Backup",
      pilar: "bastidor",
      status: "virou_card",
      resumo: "História curta de um servidor que queimou numa segunda de manhã e o que salvou a empresa.\nMostra o backup como seguro, não como custo.",
      fontes: [],
      notas: notas(5, 3, 4, 2),
      testeSeguidor: "Sim: ele se vê na história e confere o próprio backup.",
      comentarios: [
        ia("ex-03-c1", "sugestao", "Funciona melhor gravado com o técnico que atendeu o chamado.", 9),
        eu("ex-03-c2", "decisao", "Aprovada → Virou card", 6),
      ],
      cardId: "bru-01",
      origem: "samuel",
      posicao: { x: 250, y: 290 },
      criadoPor: EU,
      criadoEm: ha(10),
      atualizadoEm: ha(6),
    },
    {
      id: "ex-04",
      titulo: "Mensagem de fim de ano que o cliente responde",
      marca: "evotalks",
      formatos: ["stories", "post"],
      tema: "Datas",
      pilar: "data",
      status: "nova",
      resumo:
        "3 modelos de mensagem de fim de ano para mandar pelo WhatsApp, cada um com uma pergunta no final.\nO dono copia, adapta e manda no mesmo dia.",
      fontes: [{ titulo: "Política de mensagens do WhatsApp Business", url: "https://business.whatsapp.com/policy" }],
      notas: notas(4, 5, 1, 5),
      testeSeguidor: "Sim: ele sai com 3 mensagens prontas para copiar.",
      comentarios: [ia("ex-04-c1", "nota", "Janela curta: depois do dia 24 perde o sentido. Formato stories resolve em uma tarde.", 1)],
      janela: { de: dia(-4), ate: dia(8) },
      origem: "ia",
      posicao: { x: 640, y: 110 },
      criadoPor: "Claude",
      criadoEm: ha(1),
      atualizadoEm: ha(1),
    },
    {
      id: "ex-05",
      titulo: "5 frases que irritam o cliente no WhatsApp",
      marca: "evotalks",
      formatos: ["carrossel"],
      tema: "WhatsApp",
      pilar: "humor",
      status: "aprovada",
      resumo: "Lista bem-humorada de frases que todo mundo já recebeu (“vou estar verificando”), cada uma com a versão que resolve.\nO seguidor ri, se reconhece e corrige o próprio atendimento.",
      fontes: [],
      notas: notas(5, 5, 2, 2),
      testeSeguidor: "Sim: ele troca 5 frases do atendimento ainda hoje.",
      comentarios: [
        ia("ex-05-c1", "critica", "Muito compartilhável. Cuidado para o humor não soar como bronca no atendente.", 6),
        eu("ex-05-c2", "decisao", "Em análise → Aprovada: fazer em janeiro, depois das festas.", 2),
      ],
      origem: "ia",
      posicao: { x: 860, y: 250 },
      criadoPor: "Claude",
      criadoEm: ha(7),
      atualizadoEm: ha(2),
    },
    {
      id: "ex-06",
      titulo: "Seu WhatsApp passa confiança? 4 detalhes do perfil",
      marca: "evotalks",
      formatos: ["carrossel", "stories"],
      tema: "WhatsApp",
      pilar: "utilitario",
      status: "em_analise",
      resumo: "Foto, nome, descrição e horário: os 4 detalhes do perfil comercial que o cliente olha antes de responder.\nCada slide mostra o errado e o certo.",
      fontes: [{ titulo: "Perfil comercial no WhatsApp Business", url: "https://faq.whatsapp.com/641572844337957" }],
      notas: notas(4, 5, 2, 3),
      testeSeguidor: "Sim: ele arruma o perfil em 10 minutos.",
      comentarios: [ia("ex-06-c1", "sugestao", "Pode ser a sequência das “5 frases que irritam”: primeiro o perfil, depois a conversa.", 2)],
      origem: "ia",
      posicao: { x: 640, y: 330 },
      criadoPor: "Claude",
      criadoEm: ha(5),
      atualizadoEm: ha(2),
    },
    {
      id: "ex-07",
      titulo: "A IA lê o e-mail da sua empresa? O que mudou",
      marca: "brusoft",
      formatos: ["reels", "post"],
      tema: "IA",
      pilar: "noticia",
      status: "nova",
      resumo: "Explica, sem alarme, o que os assistentes de IA do e-mail corporativo enxergam e onde desligar.\nO dono entende o risco e sabe o que perguntar ao TI.",
      fontes: [
        { titulo: "Privacidade do Copilot no Microsoft 365", url: "https://learn.microsoft.com/copilot/microsoft-365/microsoft-365-copilot-privacy" },
      ],
      notas: notas(4, 3, 3, 4),
      testeSeguidor: "Em parte: ele entende o risco, mas a ação depende do TI.",
      comentarios: [ia("ex-07-c1", "critica", "Assunto quente, mas técnico. Precisa de um exemplo concreto para não virar notícia de TI.", 1)],
      janela: { ate: dia(21) },
      origem: "noticia",
      referenciaUrl: "https://www.instagram.com/p/exemplo-concorrente/",
      posicao: { x: 130, y: 480 },
      criadoPor: "Claude",
      criadoEm: ha(1),
      atualizadoEm: ha(1),
    },
    {
      id: "ex-08",
      titulo: "Bastidor: como montamos a sala de podcast",
      marca: "ambas",
      formatos: ["reels"],
      tema: "Bastidor",
      pilar: "bastidor",
      status: "aprovada",
      resumo: "Antes e depois da sala, em 30 segundos: tratamento acústico, luz e os dois microfones.\nMostra o cuidado das duas marcas com o que publicam.",
      fontes: [],
      notas: notas(3, 2, 4, 1),
      testeSeguidor: "Não muito: é mais marca do que utilidade.",
      comentarios: [
        ia("ex-08-c1", "critica", "Baixa utilidade para o dono de negócio. Vale como conteúdo de marca, uma vez.", 8),
        eu("ex-08-c2", "decisao", "Nova → Aprovada: gravar junto com o próximo episódio.", 5),
      ],
      origem: "samuel",
      posicao: { x: 420, y: 520 },
      criadoPor: EU,
      criadoEm: ha(9),
      atualizadoEm: ha(5),
    },
    {
      id: "ex-09",
      titulo: "Atendimento que não para nas férias coletivas",
      marca: "evotalks",
      formatos: ["post", "stories"],
      tema: "Datas",
      pilar: "produto",
      status: "nova",
      resumo: "Como deixar mensagem automática, fila e horário configurados antes do recesso.\nO dono viaja sem deixar cliente no vácuo.",
      fontes: [],
      notas: notas(3, 4, 2, 5),
      testeSeguidor: "Sim: ele configura a mensagem de ausência antes de sair.",
      comentarios: [],
      janela: { de: dia(-2), ate: dia(5) },
      origem: "ia",
      posicao: { x: 880, y: 70 },
      criadoPor: "Claude",
      criadoEm: ha(2),
      atualizadoEm: ha(2),
    },
    {
      id: "ex-10",
      titulo: "Dia do Programador: obrigado, devs",
      marca: "brusoft",
      formatos: ["post"],
      tema: "Datas",
      pilar: "data",
      status: "descartada",
      resumo: "Post de homenagem ao time de desenvolvimento.",
      fontes: [],
      notas: notas(2, 1, 1, 1),
      testeSeguidor: "Não: o seguidor não ganha nada.",
      comentarios: [
        ia("ex-10-c1", "critica", "Data interna: fala para o time, não para o cliente.", 12),
        eu("ex-10-c2", "decisao", "Descartada: a data já passou e não entrega nada ao seguidor", 11),
      ],
      motivoDescarte: "a data já passou e não entrega nada ao seguidor",
      janela: { ate: dia(-90) },
      origem: "ia",
      posicao: { x: 860, y: 500 },
      criadoPor: "Claude",
      criadoEm: ha(12),
      atualizadoEm: ha(11),
    },
  ];

  return {
    ideias,
    ligacoes: [
      { id: "ex-l1", de: "ex-01", para: "ex-02", tipo: "combina", nota: "viram um carrossel só sobre backup" },
      { id: "ex-l2", de: "ex-03", para: "ex-01", tipo: "sequencia", nota: "a história abre, o checklist fecha" },
      { id: "ex-l3", de: "ex-06", para: "ex-05", tipo: "sequencia", nota: "primeiro o perfil, depois a conversa" },
      { id: "ex-l4", de: "ex-09", para: "ex-04", tipo: "combina" },
    ],
    temas: ["Backup", "WhatsApp", "IA", "Datas", "Bastidor"],
  };
}
