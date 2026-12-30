// Estado compartilhado da interface (navegação, paginação, filtros e edição ativa).
export const appState = {
  view: "dashboard",
  query: "",
  cloudUser: null,
  availabilityPrefill: null,
  editingProcessId: null,
  editingClientId: null,
  editingDocumentId: null,
  currentGRUProcess: null,
  currentGRUService: "pedido_registro",
  listPages: { clients: 1, processes: 1, documents: 1, movements: 1 },
  processFilters: { status: "", stage: "", className: "" },
  financialFilters: { kind: "", status: "", search: "" },
  documentFilters: { type: "", processId: "" },
  rpiFilters: { rpi: "", search: "" },
  inpiServiceStatus: null,
  watchDraft: null,
  rpiUnread: 0,
  remoteRpiSyncing: false
};

/** Reinicia estado transitório de telas e formulários na troca de conta. */
export function resetAccountUiState(user) {
  appState.cloudUser = user;
  appState.rpiUnread = 0;
  appState.watchDraft = null;
  appState.editingProcessId = null;
  appState.editingClientId = null;
  appState.editingDocumentId = null;
  appState.currentGRUProcess = null;
  appState.currentGRUService = "pedido_registro";
  appState.view = "dashboard";
  appState.query = "";
  appState.listPages.clients = 1;
  appState.listPages.processes = 1;
  appState.listPages.documents = 1;
  appState.listPages.movements = 1;
  appState.inpiServiceStatus = null;
  appState.remoteRpiSyncing = false;
  Object.assign(appState.processFilters, { status: "", stage: "", className: "" });
  Object.assign(appState.financialFilters, { kind: "", status: "", search: "" });
  Object.assign(appState.documentFilters, { type: "", processId: "" });
  Object.assign(appState.rpiFilters, { rpi: "", search: "" });
}
