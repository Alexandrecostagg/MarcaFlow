import {
  json,
  authenticateRequest,
  readLimitedJson,
  sanitizeText
} from "../_shared/firebase-auth.js";

const KNOWLEDGE = [
  {
    id: "inpi-guia-entenda",
    source: "INPI - Guia Básico de Marca",
    url: "https://www.gov.br/inpi/pt-br/servicos/marcas/guia-basico",
    title: "O que a marca protege",
    text: "Marca e um nome e/ou imagem que identifica produto ou servico. Para ter exclusividade sobre ela, e preciso solicitar o registro no INPI. Antes do deposito, a busca e a classificacao correta ajudam a avaliar risco de conflito com marcas anteriores semelhantes."
  },
  {
    id: "inpi-guia-busca",
    source: "INPI - Guia Básico de Marca",
    url: "https://www.gov.br/inpi/pt-br/servicos/marcas/guia-basico",
    title: "Busca e classificacao",
    text: "O INPI recomenda fazer busca na base de marcas antes do pedido. A pesquisa pode considerar palavra-chave, numero do processo e nome do depositante. A classificacao dos produtos e servicos deve ser coerente com a atividade protegida."
  },
  {
    id: "inpi-guia-gru",
    source: "INPI - Guia Básico de Marca",
    url: "https://www.gov.br/inpi/pt-br/servicos/marcas/guia-basico",
    title: "GRU antes ou ao final do pedido",
    text: "No peticionamento pelo e-Marcas, a GRU deve ser gerada e paga antes de iniciar o pedido. No novo formulário ia-Marcas (Portaria 106/2026), a guia é emitida ao final e deve ser paga até a data de vencimento."
  },
  {
    id: "inpi-ia-marcas-2026",
    source: "INPI - Guia Rápido ia-Marcas (Portaria 106/2026)",
    url: "https://servico.marcas.ia.inpi.gov.br",
    title: "ia-Marcas: classes, processo por classe e pagamento da GRU",
    text: "No ia-Marcas (Portaria Normativa INPI/PR n. 106/2026), várias classes podem ser selecionadas no mesmo preenchimento, mas o INPI gera um número de pedido e uma GRU próprios para cada classe. Rascunhos ficam salvos por 60 dias. Sem pagamento tempestivo até o vencimento (prorrogado ao próximo dia útil se não útil), o pedido é considerado inexistente (art. 157 da LPI)."
  },
  {
    id: "inpi-guia-rpi",
    source: "INPI - Guia Básico de Marca",
    url: "https://www.gov.br/inpi/pt-br/servicos/marcas/guia-basico",
    title: "Acompanhamento pela RPI",
    text: "O acompanhamento do pedido deve considerar a Revista da Propriedade Industrial, publicada as tercas-feiras. Alertas por e-mail em Meus Pedidos sao servico extra e nao substituem a consulta a RPI."
  },
  {
    id: "inpi-guia-concessao",
    source: "INPI - Guia Básico de Marca",
    url: "https://www.gov.br/inpi/pt-br/servicos/marcas/guia-basico",
    title: "Concessao e renovacao",
    text: "Apos o deferimento, a concessao do registro ocorre automaticamente, com posterior emissao do certificado. O registro pode ser renovado a cada dez anos."
  },
  {
    id: "inpi-fluxo-prazos",
    source: "INPI - Guia Básico do Pedido de Marca",
    url: "https://www.gov.br/inpi/pt-br/servicos/marcas/arquivos/guia-basico/Guiabsicodemarcas.pdf",
    title: "Prazos principais do fluxo",
    text: "Exigencia formal deve ser respondida em ate 5 dias. Oposicao e manifestacao a oposicao trabalham com prazo de 60 dias. Exigencia de merito deve ser respondida em ate 60 dias. Recurso contra indeferimento tambem exige controle de prazo de 60 dias."
  },
  {
    id: "inpi-fluxo-merito",
    source: "INPI - Guia Básico do Pedido de Marca",
    url: "https://www.gov.br/inpi/pt-br/servicos/marcas/arquivos/guia-basico/Guiabsicodemarcas.pdf",
    title: "Exame de merito",
    text: "No exame de merito, o INPI avalia se a marca cumpre os requisitos legais e pode ou nao ser registrada. Podem ocorrer exigencias, suspensao temporaria, deferimento ou indeferimento."
  },
  {
    id: "inpi-classificacao-2026",
    source: "INPI - Classificação de Produtos e Serviços",
    url: "https://www.gov.br/inpi/pt-br/servicos/marcas/classificacao-marcas",
    title: "Classes, especificação e descrição livre",
    text: "A Classificação de Nice possui 45 classes: produtos nas classes 1 a 34 e serviços nas classes 35 a 45. A seleção deve refletir os produtos e serviços efetivamente protegidos. Itens pré-aprovados no e-Marcas reduzem o risco de exigência; a especificação livre deve ser usada somente quando necessária e precisa pertencer a uma única classe."
  },
  {
    id: "inpi-tabela-marcas-2025",
    source: "INPI - Tabela de Retribuições de Marcas",
    url: "https://www.gov.br/inpi/pt-br/servicos/marcas/NovaTabeladeRetribuiesINPI_MARCAS_Final_20_dez_25.pdf",
    title: "Taxas por classe e descontos",
    text: "Para o pedido de registro de marca por classe, a tabela vigente indicada prevê R$ 880 com especificação pré-aprovada ou R$ 1.720 com especificação livre. Para categorias elegíveis ao desconto de 50%, os valores são R$ 440 e R$ 860, respectivamente. A elegibilidade ao desconto depende da categoria do titular e deve ser confirmada no canal oficial. Custos de eventos processuais e de renovação são distintos do pedido inicial; a concessão e emissão do certificado do primeiro decênio estão isentas na tabela vigente indicada."
  },
  {
    id: "manual-marcas",
    source: "INPI - Manual de Marcas",
    url: "https://manualdemarcas.inpi.gov.br/projects/manual/wiki/Manual_de_Marcas",
    title: "Manual como referencia",
    text: "O Manual de Marcas consolida diretrizes e procedimentos de analise, instrucoes para formulacao de pedidos e acompanhamento de processos. O proprio manual informa que recebe atualizacoes periodicas."
  },
  {
    id: "marcaflow-regra-triagem",
    source: "MarcaFlow - regra operacional",
    url: "https://marcaflow.pages.dev",
    title: "Triagem nao substitui decisao juridica",
    text: "O XML da RPI e usado para triagem operacional. Antes de cumprir prazo, responder exigencia, manifestar oposicao ou tomar decisao processual, confira o despacho no PDF oficial e no Manual de Marcas vigente."
  }
];

function sanitizeProcessData(process) {
  if (!process || typeof process !== "object") return null;
  const safe = {};
  for (const [key, value] of Object.entries(process)) {
    if (typeof value === "string") {
      safe[key] = sanitizeText(value).slice(0, 500);
    } else {
      safe[key] = value;
    }
  }
  return safe;
}

function tokenize(text) {
  return String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 2);
}

function retrieveKnowledge(question) {
  const terms = tokenize(question);
  return KNOWLEDGE.map((item) => {
    const haystack = tokenize(`${item.title} ${item.text} ${item.source}`);
    const score = terms.reduce((sum, term) => sum + haystack.filter((word) => word.includes(term) || term.includes(word)).length, 0);
    return { ...item, score };
  }).filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 4);
}

function processSummary(process) {
  if (!process || typeof process !== "object") return "Nenhum processo específico selecionado.";
  return [
    `Marca: ${process.brand || "nao informada"}`,
    `Processo: ${process.number || "pre-deposito"}`,
    `Cliente: ${process.client || "nao informado"}`,
    `Classe(s): ${process.classes || "nao informadas"}`,
    `Etapa: ${process.flowStage || "nao informada"}`,
    `Status: ${process.status || "nao informado"}`,
    `Proxima acao: ${process.nextAction || "nao informada"}`,
    `Prazo legal: ${process.legalDeadline || "sem prazo"}`,
    `Prazo interno: ${process.internalDeadline || "sem prazo"}`,
    `Ultima RPI: ${process.lastRpi || "sem RPI"}`,
    `Ultimo despacho: ${process.lastDispatchCode || "sem despacho"} ${process.lastDispatchName || ""}`.trim()
  ].join("\n");
}

function extractText(response) {
  return String(response?.choices?.[0]?.message?.content || "").trim();
}

export async function onRequestPost(context) {
  const request = context.request;
  const env = context.env || {};
  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > 12000) return json({ error: "Payload muito grande." }, 413);
  const auth = await authenticateRequest(request);
  if (!auth.ok) return auth.response;

  const { payload, errorResponse } = await readLimitedJson(request, 12000);
  if (errorResponse) return errorResponse;

  const rawQuestion = String(payload.question || "").trim();
  if (rawQuestion.length < 4) return json({ error: "Pergunta muito curta.", fallback: true, sources: [] }, 400);
  const question = sanitizeText(rawQuestion).slice(0, 1200);
  if (question.length < 4) return json({ error: "Pergunta vazia apos sanitizacao.", fallback: true, sources: [] }, 400);

  const sanitizedProcess = sanitizeProcessData(payload.process || null);

  const sources = retrieveKnowledge(question);
  if (!env.DEEPSEEK_API_KEY) {
    return json({ error: "DEEPSEEK_API_KEY nao configurada.", fallback: true, sources }, 503);
  }

  const model = env.DEEPSEEK_MODEL || "deepseek-v4-flash";
  const prompt = [
    "Pergunta do usuario:",
    question,
    "",
    "Processo selecionado no MarcaFlow:",
    processSummary(sanitizedProcess),
    "",
    "Fontes recuperadas:",
    sources.map((item, index) => `[${index + 1}] ${item.title} (${item.source})\nURL: ${item.url}\n${item.text}`).join("\n\n")
  ].join("\n");

  const deepseekResponse = await fetch("https://api.deepseek.com/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
      "content-type": "application/json"
    },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      model,
      messages: [
        {
          role: "system",
          content: [
            "Voce e o Agente INPI do MarcaFlow, um assistente operacional para acompanhamento de marcas no INPI.",
            "Responda em portugues do Brasil, de forma humana, clara e pratica; nao entregue um texto generico de manual.",
            "Use somente as fontes recuperadas e o contexto do processo informado.",
            "Quando a pergunta envolver classe, categoria, enquadramento, protecao ou custo: comece explicando que o enquadramento nasce da atividade real, nao do nome da marca. Se faltarem dados, conduza a conversa e peça: produtos/servicos atuais, se fabrica/vende/presta servico, canais de venda, expansao em 12-24 meses e perfil do titular para desconto. Diga que a entrega sera classes essenciais, classes de expansao e soma do custo por classe. Se houver dados suficientes, apresente classes candidatas, a justificativa curta de cada uma e a estimativa usando os valores recuperados; separe taxa oficial de honorarios e de eventos futuros.",
            "Nao de parecer juridico definitivo. Sempre recomende conferir a RPI/PDF oficial e o Manual de Marcas vigente antes de cumprir prazo.",
            "Estruture naturalmente com titulos curtos: O que vamos proteger, O que preciso confirmar, Estimativa inicial e Proximo passo."
          ].join("\n")
        },
        { role: "user", content: prompt }
      ],
      thinking: { type: "disabled" },
      max_tokens: 900,
      stream: false
    })
  }).catch(() => null);

  if (!deepseekResponse) return json({ error: "O serviço de IA está temporariamente indisponível.", fallback: true, sources }, 503);
  const result = await deepseekResponse.json().catch(() => ({}));
  if (!deepseekResponse.ok) {
    return json({ error: "Não foi possível consultar o serviço de IA.", fallback: true, sources }, deepseekResponse.status);
  }

  const answer = extractText(result);
  if (!answer) return json({ error: "DeepSeek nao retornou texto.", fallback: true, sources }, 502);

  return json({
    answer,
    model,
    sources,
    fallback: false
  });
}

export function onRequestOptions() {
  return json({});
}
