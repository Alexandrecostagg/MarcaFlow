import { data, client, save } from "./store.js?v=2026.12.01";
import { formatDate, suggestedDiscountCategory, recommendedClasses, availabilityRisk, parseClasses } from "./business.js?v=2026.12.01";
import { stageFormRecord, sanitizeAgentInput } from "./utils.js?v=2026.12.01";
import { answerQuestionWithBackend, bindAgentAnswerEvents, parseAvailabilityCandidates } from "./agent.js?v=2026.12.01";
import { analyzeAllAgainstTarget, renderAnteriorityReport } from "./antteriority.js?v=2026.12.01";
import { diagnosisResult, availabilityResult } from "./main-views.js?v=2026.12.01";
import { showProcessForm } from "./workspace-dialogs.js?v=2026.12.01";
import { appState } from "./app-state.js?v=2026.12.01";

/** Executa a análise de anterioridade interna contra a carteira. */
export function handleAntterioritySearch(event) {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const brand = formData.get("brand");
  const classes = formData.get("classes") ? formData.get("classes").split(",").map(c => c.trim()).filter(Boolean) : [];
  const resultContainer = document.getElementById("antteriority-result");
  resultContainer.innerHTML = '<div class="empty">Analisando...</div>';
  resultContainer.innerHTML = renderAnteriorityReport(analyzeAllAgainstTarget(brand, classes));
}

/** Gera diagnóstico de classes e estimativa inicial de taxas. */
export function handleDiagnosis(event, onRender) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  if (values.clientId) {
    const holder = client(values.clientId);
    values.discountCategory = holder.discountCategory || suggestedDiscountCategory(holder.profile);
    values.naturalPersonNoSameSectorParticipation = holder.naturalPersonNoSameSectorParticipation || "";
    values.coHoldersEligible = holder.coHoldersEligible || "Não se aplica";
  }
  const suggestions = recommendedClasses(values);
  const record = stageFormRecord(event.currentTarget, data.diagnoses, { ...values, suggestions });
  save();
  delete event.currentTarget.dataset.stagedId;
  document.getElementById("diagnosis-result").innerHTML = diagnosisResult(record);
  document.querySelector("[data-use-diagnosis]")?.addEventListener("click", () => startProcessFromDiagnosis(record.id, onRender));
  document.querySelector("[data-diagnosis-ai]")?.addEventListener("click", () => requestDiagnosisInsight(record.id));
  document.querySelector("#diagnosis-result [data-go]")?.addEventListener("click", () => {
    appState.view = "availability";
    onRender();
  });
}

/** Sincroniza o enquadramento de desconto do briefing ao selecionar um cliente. */
export function syncDiagnosisDiscountFromClient(event) {
  const holder = event.target.value ? client(event.target.value) : null;
  const form = event.target.form;
  if (!holder || !form) return;
  form.elements.discountCategory.value = holder.discountCategory || suggestedDiscountCategory(holder.profile);
  form.elements.naturalPersonNoSameSectorParticipation.value = holder.naturalPersonNoSameSectorParticipation || "";
  form.elements.coHoldersEligible.value = holder.coHoldersEligible || "Não se aplica";
}

/** Classifica candidatos colados na triagem de disponibilidade. */
export function handleAvailability(event) {
  event.preventDefault();
  const values = Object.fromEntries(new FormData(event.currentTarget));
  const target = { brand: values.brand, classes: parseClasses(values.classes) };
  const candidates = parseAvailabilityCandidates(values.candidates).map((item) => ({ ...item, risk: availabilityRisk(target, item) }));
  const record = stageFormRecord(event.currentTarget, data.availabilityChecks, { ...target, candidates });
  appState.availabilityPrefill = null;
  save();
  delete event.currentTarget.dataset.stagedId;
  document.getElementById("availability-result").innerHTML = availabilityResult(record);
  document.querySelector("[data-availability-ai]")?.addEventListener("click", () => requestAvailabilityInsight(record.id));
}

/** Solicita ao agente explicação complementar para um diagnóstico salvo. */
export async function requestDiagnosisInsight(id) {
  const record = data.diagnoses.find((item) => item.id === id);
  const answer = document.getElementById("diagnosis-ai-answer");
  if (!record || !answer) return;
  answer.innerHTML = '<div class="empty">A IA está organizando os pontos de revisão...</div>';
  const question = `Para a marca ${record.brand}, cujo negócio oferece ${record.currentOffer}, com canais ${record.channels || "não informados"} e expansão ${record.expansion || "não informada"}, explique os cuidados para revisar as classes ${record.suggestions.map((item) => item.code).join(", ") || "ainda não definidas"}. Não conclua que a marca pode ser registrada; indique dados faltantes, próxima ação e fontes oficiais.`;
  answer.innerHTML = await answerQuestionWithBackend(question);
}

/** Solicita ao agente resumo operacional da triagem de disponibilidade. */
export async function requestAvailabilityInsight(id) {
  const record = data.availabilityChecks.find((item) => item.id === id);
  const answer = document.getElementById("availability-ai-answer");
  if (!record || !answer) return;
  answer.innerHTML = '<div class="empty">A IA está preparando a síntese da triagem...</div>';
  const candidates = record.candidates.map((item) => `${item.brand} (${item.classes.join(", ") || "sem classe"}; ${item.status || "sem status"}; risco ${item.risk})`).join("; ");
  const question = `Resuma a triagem de disponibilidade para a marca ${record.brand}, pretendida nas classes ${record.classes.join(", ")}. Resultados relevantes: ${candidates}. Não declare disponibilidade ou registrabilidade. Informe risco principal, dados faltantes, próxima ação e a necessidade de conferir a base e o Manual de Marcas.`;
  answer.innerHTML = await answerQuestionWithBackend(question);
}

/** Cria um pré-processo a partir de um diagnóstico salvo. */
export function startProcessFromDiagnosis(id, onRender) {
  const record = data.diagnoses.find((item) => item.id === id);
  if (!record) return;
  if (!record.clientId) {
    alert("Vincule ou cadastre o titular antes de criar o pré-processo.");
    appState.view = "clients";
    onRender();
    return;
  }
  showProcessForm({
    brand: record.brand,
    clientId: record.clientId,
    classes: record.suggestions.map((item) => item.code).join(", "),
    presentation: record.presentation,
    nature: "Produto e serviço",
    flowStage: "Busca prévia",
    status: "Preparação",
    nextAction: "Validar classes e concluir busca de anterioridade",
    specification: record.currentOffer,
    salesChannels: record.channels,
    geographicScope: "Brasil",
    priorRisk: record.knownSimilar ? "Médio" : "Não avaliado",
    notes: `Diagnóstico criado em ${formatDate(record.createdAt.slice(0, 10))}. Expansão: ${record.expansion || "não informada"}. Marcas semelhantes informadas: ${record.knownSimilar || "nenhuma"}.`
  }, null, onRender);
}

/** Envia uma pergunta ao Agente INPI e vincula ações da resposta. */
export async function submitAgentQuestion(form) {
  const answer = document.getElementById("agent-answer");
  answer.innerHTML = `<div class="empty">Consultando agente...</div>`;
  const values = Object.fromEntries(new FormData(form));
  const sanitizedQuestion = sanitizeAgentInput(values.question);
  if (sanitizedQuestion.length < 4) {
    answer.innerHTML = `<div class="empty">Pergunta muito curta. Digite pelo menos 4 caracteres.</div>`;
    return;
  }
  answer.innerHTML = await answerQuestionWithBackend(sanitizedQuestion, values.processId);
  bindAgentAnswerEvents(answer);
}

/** Handler de submit do formulário do Agente INPI. */
export async function handleAgentSubmit(event) {
  event.preventDefault();
  await submitAgentQuestion(event.currentTarget);
}
