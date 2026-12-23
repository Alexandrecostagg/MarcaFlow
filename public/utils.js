const flowStageByStatus = {
  Preparação: "Busca prévia",
  "Pagamento pendente": "Depósito",
  Protocolado: "Depósito",
  "Publicado na RPI": "Publicação",
  "Em exame": "Exame",
  Deferido: "Concessão",
  Registrado: "Registro",
  "Com exigência": "Exame",
  "Com oposição": "Oposição",
  Indeferido: "Recurso"
};

function legacyDiscountCategory(item) {
  if (item.discountEligible === "Sim") return item.profile === "MEI" ? "mei" : "a_confirmar";
  if (item.discountEligible === "Não") return "nao_elegivel";
  return "a_confirmar";
}

function escapeHtml(value) {
  return String(value || "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}

function openModal(id) { document.getElementById(id).showModal(); }
function closeModal(id) { document.getElementById(id).close(); }

// O store já apresenta este erro recuperável; interromper o handler mantém o formulário.
function guardWorkspaceAction(action) {
  const handle = error => { if (error?.code !== "workspace/storage-error") throw error; };
  return function (...args) {
    try {
      const result = action.apply(this, args);
      return result && typeof result.catch === "function" ? result.catch(handle) : result;
    } catch (error) { return handle(error); }
  };
}

// Uma tentativa sem gravação reutiliza o registro; submissões já salvas criam histórico.
function stageFormRecord(form, records, values) {
  const current = records.find(item => item.id === form.dataset.stagedId);
  if (current) return Object.assign(current, values);
  const record = { id: crypto.randomUUID(), createdAt: new Date().toISOString(), ...values };
  form.dataset.stagedId = record.id;
  records.unshift(record);
  return record;
}

function sanitizeXmlText(xmlText) {
  if (typeof xmlText !== "string") throw new Error("XML inválido: texto não é string.");
  if (xmlText.length > 10485760) throw new Error("XML muito grande: limite de 10MB excedido.");
  const dangerous = [
    /<!ENTITY\s+/gi,
    /<!DOCTYPE\s+/gi,
    /<!\[CDATA\b/gi,
    /<script\b[\s\S]*?<\/script>/gi,
    /javascript\s*:/gi,
    /on\w+\s*=/gi
  ];
  for (const pattern of dangerous) {
    if (pattern.test(xmlText)) {
      throw new Error("XML bloqueado: conteúdo potencialmente perigoso detectado.");
    }
  }
  return xmlText;
}

function validateJsonPayload(text, { maxBytes = 5242880, maxRecords = 5000 } = {}) {
  if (typeof text !== "string") throw new Error("Payload inválido: não é string.");
  if (text.length > maxBytes) throw new Error(`Arquivo muito grande: limite de ${Math.round(maxBytes / 1048576)}MB excedido.`);
  try {
    const parsed = JSON.parse(text);
    if (parsed === null) throw new Error("JSON vazio ou nulo.");
    if (Array.isArray(parsed) && parsed.length > maxRecords) throw new Error(`Arquivo com mais de ${maxRecords} registros.`);
    if (typeof parsed === "object" && !Array.isArray(parsed) && parsed.processes && Array.isArray(parsed.processes) && parsed.processes.length > maxRecords) {
      throw new Error(`Arquivo com mais de ${maxRecords} registros.`);
    }
    return parsed;
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error("JSON inválido: formato incorreto.");
    throw error;
  }
}

function isIsoDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validateMonitorReport(text) {
  if (typeof text !== "string" || text.length > 5242880) throw new Error("Relatório inválido ou maior que 5 MB.");
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("JSON inválido: formato incorreto.");
  }
  if (!parsed || typeof parsed !== "object") throw new Error("Relatório inválido: objeto esperado.");
  if (!parsed.rpi || !isIsoDate(parsed.publicationDate)) throw new Error("Relatório sem edição ou data de publicação válida.");
  if (!Array.isArray(parsed.movements)) throw new Error("Relatório inválido: campo 'movements' ausente ou inválido.");
  if (parsed.movements.length > 2000) throw new Error("Relatório com mais de 2000 movimentos.");
  for (const movement of parsed.movements) {
    if (!movement || typeof movement !== "object" || Array.isArray(movement)) throw new Error("Relatório inválido: movimento inválido.");
    for (const field of ["publicationDate", "legalDeadline", "internalDeadline"]) {
      const value = movement[field];
      if (value !== undefined && value !== null && value !== "" && !isIsoDate(value)) throw new Error(`Relatório inválido: data inválida em ${field}. Use AAAA-MM-DD.`);
    }
    if (movement.processNumber && !/^\d+$/.test(String(movement.processNumber))) {
      throw new Error("Relatório inválido: número de processo contém caracteres não numéricos.");
    }
  }
  return parsed;
}

function sanitizeAgentInput(text) {
  return String(text || "")
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<\/?script\b/gi, "")
    .replace(/javascript:/gi, "")
    .replace(/on\w+\s*=/gi, "")
    .replace(/[`\\"']/g, "")
    .replace(/[\r\n]+/g, " ")
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .trim();
}

function normalizeKey(value) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function valueOf(record, ...keys) {
  for (const key of keys) {
    const value = record[normalizeKey(key)];
    if (value !== undefined && value !== "") return value;
  }
  return "";
}

function showCloudError(error) {
  console.error(error);
  alert("Não foi possível sincronizar com o Firebase. Os dados continuam salvos neste navegador.");
}

function downloadJson(payload, fileName) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: fileName });
  link.click();
  URL.revokeObjectURL(url);
}

function safeHttpUrl(value) {
  const raw = String(value || "").trim();
  if (!/^https?:\/\//i.test(raw)) return "";
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : "";
  } catch {
    return "";
  }
}

export { escapeHtml, openModal, closeModal, guardWorkspaceAction, stageFormRecord, sanitizeXmlText, validateJsonPayload, validateMonitorReport, isIsoDate, sanitizeAgentInput, normalizeKey, valueOf, showCloudError, downloadJson, safeHttpUrl, flowStageByStatus, legacyDiscountCategory };
