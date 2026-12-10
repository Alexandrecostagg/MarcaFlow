import { flowStageByStatus, legacyDiscountCategory } from "./utils.js?v=2026.12.01";
import { createWorkspaceSession, emptyWorkspace, normalizeWorkspace, workspaceKey, STORAGE_KEY } from "./workspace.js?v=2026.12.01";
import { browserAsyncStorage, isIdbAvailable } from "./idb-storage.js?v=2026.12.01";

const iso = (offset = 0) => {
  const date = new Date();
  date.setDate(date.getDate() + offset);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

const seed = emptyWorkspace();
const dispatch = (name, detail) => window.dispatchEvent?.(new CustomEvent(name, { detail }));
function tabSessionId() {
  if (typeof sessionStorage === "undefined") return "default";
  const id = sessionStorage.getItem("marcaflow-tab") || crypto.randomUUID();
  sessionStorage.setItem("marcaflow-tab", id);
  return id;
}
const workspaceSession = createWorkspaceSession({
  storage: localStorage,
  asyncStorage: isIdbAvailable() ? browserAsyncStorage : null,
  sessionId: tabSessionId(),
  canApplyRemote: () => typeof document === "undefined" || (!document.querySelector("dialog[open], #financial-entry-form") && !document.activeElement?.closest("form")),
  transport: {
    load: uid => window.marcaFlowCloud.loadWorkspace(uid),
    save: (uid, payload, revision) => window.marcaFlowCloud.saveWorkspace(uid, payload, revision),
    watch: (uid, next, error) => window.marcaFlowCloud.watchWorkspace(uid, next, error),
    migrateToV2: (uid, payload, revision) => window.marcaFlowCloud.migrateWorkspaceToV2(uid, payload, revision)
  },
  onChange: () => dispatch("marcaflow:workspace"),
  onStatus: state => dispatch("marcaflow:sync", state)
});
const data = workspaceSession.data;
void workspaceSession.start();

function load() {
  return normalizeWorkspace(workspaceSession.snapshot()?.payload || emptyWorkspace(), { allowMultiDoc: workspaceSession.isMultiDoc });
}

function save() {
  try { workspaceSession.save(data); }
  catch (error) { dispatch("marcaflow:storage-error", { error }); throw error; }
}

// Substitui o workspace em memória preservando a referência exportada.
function setData(next) {
  const normalized = normalizeWorkspace(next, { allowMultiDoc: workspaceSession.isMultiDoc });
  for (const key of Object.keys(data)) delete data[key];
  Object.assign(data, normalized);
}

function ensureCollections() {
  data.clients ||= [];
  data.processes ||= [];
  data.documents ||= [];
  data.movements ||= [];
  data.imports ||= [];
  data.diagnoses ||= [];
  data.availabilityChecks ||= [];
  data.financial ||= emptyWorkspace().financial;
  data.clients.forEach((item) => {
    item.legalNature ||= "";
    item.businessActivity ||= "";
    item.discountEligible ||= "";
    item.discountCategory ||= legacyDiscountCategory(item);
    item.naturalPersonNoSameSectorParticipation ||= "";
    item.coHoldersEligible ||= "Não se aplica";
    item.discountEvidence ||= "";
  });
  data.processes.forEach((item) => {
    item.flowStage ||= flowStageByStatus[item.status] || "Exame";
    item.filingDate ||= "";
    item.lastRpi ||= "";
    item.lastDispatchCode ||= "";
    item.lastDispatchName ||= "";
    item.lastPublicationDate ||= "";
    item.nextAction ||= "Próxima ação a definir";
    item.nature ||= "";
    item.specification ||= "";
    item.salesChannels ||= "";
    item.geographicScope ||= "";
    item.logoReference ||= "";
    item.priorRisk ||= "Não avaliado";
  });
}

function client(id) { return data.clients.find((item) => item.id === id) || { name: "Cliente não informado" }; }
function processById(id) { return data.processes.find((item) => item.id === id); }

function legacyWorkspace() {
  const text = localStorage.getItem("marcaflow-v1");
  if (!text) return null;
  const previous = JSON.parse(text);
  const financial = localStorage.getItem("marcaflow-financial-data");
  if (financial) previous.financial = JSON.parse(financial);
  return normalizeWorkspace(previous);
}

export { data, seed, STORAGE_KEY, iso, client, processById, load, save, setData, ensureCollections, workspaceSession, workspaceKey, legacyWorkspace };
