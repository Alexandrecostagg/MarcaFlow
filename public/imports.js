import { data, client, processById, save, setData, ensureCollections, workspaceSession } from "./store.js?v=2026.12.01";
import { normalizeWorkspace } from "./workspace.js?v=2026.12.01";
import { normalizeKey, valueOf, downloadJson, sanitizeXmlText, validateJsonPayload, validateMonitorReport, isIsoDate } from "./utils.js?v=2026.12.01";
import { flowStageByStatus, addDays, brToIso, iso, parseClasses, suggestedDiscountCategory, discountAssessment } from "./business.js?v=2026.12.01";
import { openModal, closeModal } from "./utils.js?v=2026.12.01";
import { appState } from "./app-state.js?v=2026.12.01";

const dispatchRule = {
  check(name) {
    const text = name.toLowerCase();
    if (text.includes("publicação de pedido") && text.includes("oposição")) return { status: "Publicado na RPI", stage: "Publicação", action: "Monitorar prazo de oposição", legalDays: 60, internalDays: 55, tone: "blue" };
    if (text.includes("oposição")) return { status: "Com oposição", stage: "Oposição", action: "Preparar manifestação à oposição", legalDays: 60, internalDays: 55, tone: "red" };
    if (text.includes("exigência formal")) return { status: "Com exigência", stage: "Exame", action: "Responder exigência formal", legalDays: 5, internalDays: 4, tone: "red" };
    if (text.includes("exigência")) return { status: "Com exigência", stage: "Exame", action: "Responder exigência", legalDays: 60, internalDays: 55, tone: "amber" };
    if (text.includes("indeferimento")) return { status: "Indeferido", stage: "Recurso", action: "Avaliar recurso contra indeferimento", legalDays: 60, internalDays: 55, tone: "red" };
    if (text.includes("concessão de registro")) return { status: "Registrado", stage: "Registro", action: "Baixar e arquivar certificado", tone: "green" };
    if (text.includes("deferimento do pedido")) return { status: "Deferido", stage: "Concessão", action: "Acompanhar concessão automática", tone: "green" };
    return { action: "Conferir despacho no PDF oficial", tone: "gray" };
  },
  apply(name) { return dispatchRule.check(name); }
};

function severityTone(severity) {
  return ({ critico: "red", atencao: "amber", informativo: "green", revisar: "gray" })[String(severity || "").toLowerCase()] || "gray";
}

function movementIdFromReport(report, movement) {
  return `${report.rpi || movement.rpi}:${movement.processNumber}:${movement.dispatchCode}`;
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = "", quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') { field += '"'; index += 1; }
      else quoted = !quoted;
    } else if (char === ";" && !quoted) { row.push(field.trim()); field = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && text[index + 1] === "\n") index += 1;
      row.push(field.trim()); field = "";
      if (row.some(Boolean)) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field.trim());
  if (row.some(Boolean)) rows.push(row);
  if (rows.length < 2) return [];
  const headers = rows.shift().map(normalizeKey);
  return rows.map(values => Object.fromEntries(headers.map((header, index) => [header, values[index] || ""])));
}

function standardizeImportedProcess(record, workspace = data) {
  const data = workspace;
  record = Object.fromEntries(Object.entries(record).map(([key, value]) => [normalizeKey(key), value]));
  const clientName = valueOf(record, "client", "cliente", "titular", "razao social", "nome titular");
  const brand = valueOf(record, "brand", "marca");
  const classes = valueOf(record, "classes", "classes nice", "classe", "classe de nice", "classlist");
  if (!brand || !clientName || !classes) throw new Error("Cada linha precisa informar marca, titular/cliente e classes.");
  const rawNumber = valueOf(record, "number", "numero processo", "numero do processo", "numero pedido", "numero do pedido", "processo");
  if (typeof rawNumber !== "string" && (typeof rawNumber !== "number" || !Number.isSafeInteger(rawNumber) || rawNumber < 0)) throw new Error("Número de processo inválido: informe texto ou um número inteiro não negativo.");
  const number = String(rawNumber).replace(/\D/g, "");
  const existing = number && data.processes.find(item => String(item.number || "").replace(/\D/g, "") === number);
  const clientDocument = valueOf(record, "clientdocument", "cpf cnpj", "documento", "cpf/cnpj");
  if (typeof clientDocument !== "string" && (typeof clientDocument !== "number" || !Number.isSafeInteger(clientDocument) || clientDocument < 0)) throw new Error("Documento do titular inválido: informe CPF/CNPJ como texto.");
  const documentKey = normalizeKey(clientDocument);
  if (String(clientDocument).trim() && !documentKey) throw new Error("Documento do titular inválido: informe CPF/CNPJ como texto.");
  const names = data.clients.filter(item => normalizeKey(item.name) === normalizeKey(clientName));
  let currentClient;
  if (documentKey) {
    const matches = data.clients.filter(item => normalizeKey(item.document) === documentKey);
    if (matches.length > 1) throw new Error("Há clientes com o mesmo documento. Revise os cadastros antes de importar.");
    currentClient = matches[0];
  } else if (names.length > 1) {
    currentClient = names.find(item => item.id === existing?.clientId);
    if (!currentClient) throw new Error("Titular ambíguo: há clientes com o mesmo nome. Informe CPF/CNPJ para identificar o titular.");
  } else currentClient = names[0];
  if (!currentClient) {
    currentClient = {
      id: crypto.randomUUID(), name: clientName, document: clientDocument,
      email: valueOf(record, "email"), phone: valueOf(record, "telefone", "phone"), contact: valueOf(record, "responsavel", "contato"),
      profile: valueOf(record, "perfil") || "Empresa", legalNature: valueOf(record, "natureza juridica"), businessActivity: valueOf(record, "atividade", "atividade compativel", "cnae"),
      discountCategory: valueOf(record, "categoria desconto inpi", "categoria desconto", "enquadramento desconto") || suggestedDiscountCategory(valueOf(record, "perfil")),
      naturalPersonNoSameSectorParticipation: valueOf(record, "pf sem participacao no ramo", "pessoa natural sem empresa no ramo"),
      coHoldersEligible: valueOf(record, "cotitulares elegiveis", "cotitulares desconto") || "Não se aplica",
      discountEvidence: valueOf(record, "comprovante desconto", "validacao desconto"), discountEligible: valueOf(record, "elegivel desconto", "desconto inpi")
    };
    currentClient.discountEligible = discountAssessment(currentClient).percent ? "Sim" : currentClient.discountCategory === "nao_elegivel" ? "Não" : "";
    data.clients.push(currentClient);
  }
  // Atualizações parciais não apagam dados ausentes ou vazios no arquivo.
  const optional = (field, fallback, ...aliases) => {
    const value = valueOf(record, field, ...aliases);
    return value !== undefined && value !== null && value !== "" && !(typeof value === "string" && !value.trim()) ? value : (existing?.[field] ?? fallback);
  };
  const process = {
    id: existing?.id || crypto.randomUUID(), brand, clientId: currentClient.id, number,
    classes: Array.isArray(record.classlist) ? record.classlist.join(", ") : classes,
    flowStage: optional("flowStage", "Exame", "etapa"),
    filingDate: optional("filingDate", "", "data deposito", "data de deposito"),
    presentation: optional("presentation", "Nominativa", "apresentacao"),
    status: optional("status", "Em exame"),
    owner: optional("owner", "", "responsavel processo"),
    nextAction: optional("nextAction", "Conferir situação no INPI", "proxima acao"),
    legalDeadline: optional("legalDeadline", "", "prazo legal"),
    internalDeadline: optional("internalDeadline", "", "prazo interno"),
    lastRpi: optional("lastRpi", "", "ultima rpi"),
    lastDispatchCode: optional("lastDispatchCode", "", "codigo despacho"),
    lastDispatchName: optional("lastDispatchName", "", "nome despacho"),
    lastPublicationDate: optional("lastPublicationDate", "", "data publicacao"),
    specificationType: optional("specificationType", "", "tipo especificacao"),
    nature: optional("nature", "", "natureza"),
    specification: optional("specification", "", "especificacao", "produtos servicos"),
    salesChannels: optional("salesChannels", "", "canais venda"),
    geographicScope: optional("geographicScope", "", "area atuacao"),
    logoReference: optional("logoReference", "", "logo arquivo"),
    priorRisk: optional("priorRisk", "Não avaliado", "risco anterioridade"),
    notes: optional("notes", "", "observacoes")
  };
  const dateFields = { filingDate: "data de depósito", lastPublicationDate: "data da última publicação", legalDeadline: "prazo legal", internalDeadline: "prazo interno" };
  for (const [field, label] of Object.entries(dateFields)) {
    const value = process[field];
    if (value !== undefined && value !== null && value !== "" && !isIsoDate(value)) throw new Error(`Data inválida em ${label} do processo ${number || brand}. Use AAAA-MM-DD.`);
  }
  if (existing) Object.assign(existing, process); else data.processes.unshift(process);
}

function importPortfolio(text, fileName) {
  if (workspaceSession.hasUnpersistedChanges) throw new Error("Salve ou exporte as alterações em memória antes de importar outra carteira.");
  const parsed = fileName.toLowerCase().endsWith(".csv") ? parseCsv(text) : validateJsonPayload(text);
  const records = Array.isArray(parsed) ? parsed : (parsed.processes || []);
  if (!records.length) throw new Error("O arquivo não contém processos para importar.");
  const allowMultiDoc = workspaceSession.isMultiDoc;
  const previous = normalizeWorkspace(data, { allowMultiDoc });
  const next = normalizeWorkspace(data, { allowMultiDoc });
  records.forEach(record => standardizeImportedProcess(record, next));
  try { setData(next); ensureCollections(); save(); }
  catch (error) { setData(previous); workspaceSession.rollbackMemoryDraft(previous); throw error; }
  window.view = "processes";
  window.render();
  alert(`${records.length} processo(s) importado(s). Revise os campos de prazo e a publicação oficial da RPI antes de qualquer providência.`);
}

function applyValidatedMonitorReport(report, { fileName = "", source = "monitor-json", silent = false } = {}) {
  const tracked = new Map(data.processes.filter(p => p.number).map(p => [p.number.replace(/\D/g, ""), p]));
  let matches = 0;
  let found = 0;
  report.movements.forEach((movement) => {
    const number = String(movement.processNumber || "").replace(/\D/g, "");
    const process = tracked.get(number);
    if (!process) return;
    matches += 1;
    const id = movementIdFromReport(report, movement);
    if (data.movements.some(item => item.id === id)) return;
    const incomingDate = movement.publicationDate || report.publicationDate;
    if (!process.lastPublicationDate || incomingDate >= process.lastPublicationDate) {
      process.status = movement.status || process.status;
      process.flowStage = movement.flowStage || process.flowStage;
      process.nextAction = movement.nextAction || process.nextAction;
      process.lastRpi = `RPI ${report.rpi || movement.rpi || ""}`.trim();
      process.lastDispatchCode = movement.dispatchCode || process.lastDispatchCode;
      process.lastDispatchName = movement.dispatchName || process.lastDispatchName;
      process.lastPublicationDate = movement.publicationDate || report.publicationDate || process.lastPublicationDate;
      process.legalDeadline = movement.legalDeadline || process.legalDeadline;
      process.internalDeadline = movement.internalDeadline || process.internalDeadline;
    }
    data.movements.unshift({
      id,
      rpi: `RPI ${report.rpi || movement.rpi || ""}`.trim(),
      publicationDate: movement.publicationDate || report.publicationDate,
      importedAt: iso(),
      processId: process.id,
      processNumber: number,
      brand: process.brand,
      dispatchCode: movement.dispatchCode || "Sem código",
      dispatchName: movement.dispatchName || "Despacho sem nome",
      complementaryText: movement.complementaryText || "",
      tone: severityTone(movement.severity)
    });
    found += 1;
  });
  data.imports.unshift({
    id: crypto.randomUUID(),
    rpi: `RPI ${report.rpi || ""}`.trim(),
    date: report.publicationDate || iso(),
    importedAt: iso(),
    fileName: fileName || `RPI-${report.rpi}`,
    totalProcesses: report.totalProcesses || 0,
    matches,
    movements: found,
    sourceSha256: report.sourceSha256 || "",
    source,
    collisions: Array.isArray(report.collisions) ? report.collisions.slice(0, 50) : [],
    aiAnalysis: report.aiAnalysis && typeof report.aiAnalysis === "object" ? report.aiAnalysis : null
  });
  Object.assign(appState.rpiFilters, { rpi: "", search: "" });
  appState.listPages.movements = 1;
  save();
  if (!silent) {
    window.view = "rpi";
    window.render();
    alert(`${found} novo(s) despacho(s) importado(s) do relatório para ${matches} processo(s) da carteira.`);
  }
  return { matches, found };
}

function importMonitorReportJson(jsonText, fileName) {
  const report = validateMonitorReport(jsonText);
  return applyValidatedMonitorReport(report, { fileName, source: "monitor-json", silent: false });
}

function applyRemoteRpiAnalysis(rawReport, options = {}) {
  const report = validateMonitorReport(JSON.stringify(rawReport));
  return applyValidatedMonitorReport(report, {
    fileName: `servico-inpi-RPI-${report.rpi}.json`,
    source: "own-inpi-service",
    silent: Boolean(options.silent)
  });
}

async function syncWithOwnRpiService({ syncFirst = false, automatic = false, onRender = () => {} } = {}) {
  const token = await window.marcaFlowCloud?.getIdToken?.();
  if (!token) {
    appState.inpiServiceStatus = { configured: false, ok: false };
    return null;
  }
  const statusRes = await fetch("/api/inpi-monitor", {
    headers: { authorization: `Bearer ${token}` }
  }).catch(() => null);
  if (!statusRes || !statusRes.ok) return null;
  const status = await statusRes.json().catch(() => null);
  appState.inpiServiceStatus = status;
  if (!status?.configured || (!status.ok && !syncFirst)) {
    onRender();
    return status;
  }

  const normalizedLastRpi = `RPI ${status.lastRpi || ""}`.trim();
  const alreadyHasLatest = Boolean(status.lastRpi) && data.imports.some(imp => imp.rpi === normalizedLastRpi || imp.rpi === String(status.lastRpi));
  if (automatic && (alreadyHasLatest || !data.processes.length || ["unsaved", "conflict", "error"].includes(workspaceSession.status))) {
    return status;
  }

  appState.remoteRpiSyncing = true;
  if (!automatic) onRender();
  try {
    const analyzeRes = await fetch("/api/inpi-monitor", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({
        syncFirst,
        processes: data.processes.map(p => ({
          id: p.id,
          number: p.number || "",
          brand: p.brand || "",
          classes: p.classes || "",
          status: p.status || "",
          flowStage: p.flowStage || "",
          nextAction: p.nextAction || "",
          owner: p.owner || ""
        }))
      })
    }).catch(() => null);
    if (!analyzeRes) throw new Error("Serviço próprio INPI indisponível.");
    const report = await analyzeRes.json().catch(() => ({}));
    if (!analyzeRes.ok || report.fallback) throw new Error(report.error || "Não foi possível analisar a última RPI.");
    appState.inpiServiceStatus = { ...appState.inpiServiceStatus, configured: true, ok: true, lastRpi: report.rpi, lastPublicationDate: report.publicationDate };
    applyRemoteRpiAnalysis(report, { silent: true });
    onRender();
    return report;
  } finally {
    appState.remoteRpiSyncing = false;
  }
}

function importRpiXml(xmlText, fileName) {
  const sanitized = sanitizeXmlText(xmlText);
  const xml = new DOMParser().parseFromString(sanitized, "application/xml");
  if (xml.querySelector("parsererror")) throw new Error("O arquivo XML não pôde ser interpretado.");
  const magazine = xml.querySelector("revista");
  if (!magazine) throw new Error("O arquivo não contém a raiz <revista> esperada.");
  const rpiNumber = magazine.getAttribute("numero") || "RPI";
  const publicationDate = brToIso(magazine.getAttribute("data"));
  const tracked = new Map(data.processes.filter(p => p.number).map(p => [p.number.replace(/\D/g, ""), p]));
  let matches = 0;
  let found = 0;
  xml.querySelectorAll("processo").forEach(node => {
    const number = (node.getAttribute("numero") || "").replace(/\D/g, "");
    const process = tracked.get(number);
    if (!process) return;
    matches += 1;
    node.querySelectorAll(":scope > despachos > despacho").forEach(dispatch => {
      const dispatchName = dispatch.getAttribute("nome") || "Despacho sem nome";
      const dispatchCode = dispatch.getAttribute("codigo") || "Sem código";
      const complementaryText = (dispatch.querySelector("texto-complementar")?.textContent || "").replace(/\s+/g, " ").trim();
      const movementId = `${rpiNumber}:${number}:${dispatchCode}`;
      if (data.movements.some(item => item.id === movementId)) return;
      const rule = dispatchRule.apply(dispatchName);
      if (!process.lastPublicationDate || publicationDate >= process.lastPublicationDate) {
      process.status = rule.status || process.status;
      process.flowStage = rule.stage || process.flowStage;
      process.nextAction = rule.action;
      process.lastRpi = `RPI ${rpiNumber}`;
      process.lastDispatchCode = dispatchCode;
      process.lastDispatchName = dispatchName;
      process.lastPublicationDate = publicationDate;
      if (rule.legalDays) process.legalDeadline = addDays(publicationDate, rule.legalDays);
      if (rule.internalDays) process.internalDeadline = addDays(publicationDate, rule.internalDays);
      }
      data.movements.unshift({ id: movementId, rpi: `RPI ${rpiNumber}`, publicationDate, importedAt: iso(), processId: process.id, processNumber: number, brand: process.brand, dispatchCode, dispatchName, complementaryText, tone: rule.tone });
      found += 1;
    });
  });
  data.imports.unshift({ id: crypto.randomUUID(), rpi: `RPI ${rpiNumber}`, date: publicationDate, importedAt: iso(), fileName, totalProcesses: xml.querySelectorAll("processo").length, matches, movements: found });
  Object.assign(appState.rpiFilters, { rpi: "", search: "" });
  appState.listPages.movements = 1;
  save();
  window.view = "rpi";
  window.render();
  alert(`${found} despacho(s) importado(s) para ${matches} processo(s) da carteira. Confira os resultados no PDF oficial.`);
}

function exportTrackedPortfolio() {
  const processes = data.processes.filter(item => item.number).map(item => ({
    number: item.number.replace(/\D/g, ""),
    brand: item.brand,
    client: client(item.clientId).name,
    clientDocument: client(item.clientId).document || "",
    classes: item.classes,
    classList: parseClasses(item.classes),
    presentation: item.presentation,
    flowStage: item.flowStage,
    status: item.status,
    owner: item.owner,
    nextAction: item.nextAction,
    filingDate: item.filingDate,
    legalDeadline: item.legalDeadline,
    internalDeadline: item.internalDeadline,
    lastRpi: item.lastRpi,
    lastDispatchCode: item.lastDispatchCode,
    lastDispatchName: item.lastDispatchName,
    lastPublicationDate: item.lastPublicationDate,
    nature: item.nature,
    specification: item.specification,
    specificationType: item.specificationType || "",
    salesChannels: item.salesChannels,
    geographicScope: item.geographicScope,
    logoReference: item.logoReference,
    priorRisk: item.priorRisk,
    notes: item.notes
  }));
  downloadJson({ exportedAt: new Date().toISOString(), source: "MarcaFlow", processes }, "carteira-monitorada.json");
}

export { dispatchRule, severityTone, movementIdFromReport, parseCsv, standardizeImportedProcess, importPortfolio, importMonitorReportJson, applyRemoteRpiAnalysis, syncWithOwnRpiService, importRpiXml, exportTrackedPortfolio };
