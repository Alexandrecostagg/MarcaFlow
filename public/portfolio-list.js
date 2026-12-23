export const LIST_PAGE_SIZE = 25;

export function paginate(items, requestedPage = 1) {
  const total = items.length, pages = Math.max(1, Math.ceil(total / LIST_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(requestedPage)) || 1));
  const offset = (page - 1) * LIST_PAGE_SIZE;
  return { items: items.slice(offset, offset + LIST_PAGE_SIZE), page, pages, total, from: total ? offset + 1 : 0, to: Math.min(offset + LIST_PAGE_SIZE, total) };
}

export function selectProcesses(workspace, { query = '', status = '', stage = '', className = '' } = {}) {
  const term = query.trim().toLowerCase();
  if (!term && !status && !stage && !className) return workspace.processes;
  const names = term ? new Map(workspace.clients.map(item => [item.id, item.name])) : null;
  return workspace.processes.filter(item => (!status || item.status === status)
    && (!stage || item.flowStage === stage)
    && (!className || String(item.classes || '').split(',').some(value => value.trim() === className))
    && (!term || [item.brand, item.number, item.status, item.flowStage, item.classes, item.lastRpi, item.lastDispatchCode, names.get(item.clientId) ?? 'Cliente não informado'].join(' ').toLowerCase().includes(term)));
}

export function selectClients(clients, query = '') {
  const term = query.trim().toLowerCase();
  return clients.filter(item => !term || [item.name, item.document, item.email, item.contact].join(' ').toLowerCase().includes(term));
}

export function processCountsByClient(processes) {
  const counts = new Map();
  for (const process of processes) counts.set(process.clientId, (counts.get(process.clientId) || 0) + 1);
  return counts;
}

export function selectDocuments(documents, processes, { query = '', type = '', processId = '' } = {}) {
  const term = query.trim().toLowerCase();
  if (!term && !type && !processId) return documents;
  const processMap = term ? new Map(processes.map(item => [item.id, item])) : null;
  return documents.filter(doc => (!type || doc.type === type)
    && (!processId || doc.processId === processId)
    && (!term || [doc.name, doc.type, doc.reference, doc.notes, processMap.get(doc.processId)?.brand, processMap.get(doc.processId)?.number].join(' ').toLowerCase().includes(term)));
}

export function selectMovements(movements, { query = '', rpi = '', search = '' } = {}) {
  const term = (search || query).trim().toLowerCase();
  if (!term && !rpi) return movements;
  return movements.filter(item => (!rpi || item.rpi === rpi)
    && (!term || [item.brand, item.processNumber, item.dispatchCode, item.dispatchName, item.rpi].join(' ').toLowerCase().includes(term)));
}
