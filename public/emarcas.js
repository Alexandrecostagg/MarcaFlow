// A integração automática depende de um contrato de API confirmado com o INPI.
// O fluxo operacional disponível é a importação de publicações oficiais da RPI.
const E_MARCAS_BASE_URL = "https://www.gov.br/inpi/pt-br/servicos/marcas/e-marcas";
const unavailable = "Sincronização automática ainda não conectada. Consulte o portal oficial ou importe a RPI.";
async function syncWithEMarcas() { return { success: false, error: unavailable }; }
async function fetchProcessStatus() { throw new Error(unavailable); }
function updateProcessFromEMarcas() { throw new Error(unavailable); }
function renderSyncPanel() {
  return `<div class="panel"><div class="panel-body"><p>Atualize a carteira com publicações oficiais, mantendo a origem de cada despacho.</p><div class="page-actions"><a class="primary-button" href="${E_MARCAS_BASE_URL}" target="_blank" rel="noreferrer">Abrir e-Marcas</a><button class="secondary-button" data-go="rpi">Importar publicação RPI</button></div></div></div>`;
}
function handleFullSync() { alert(unavailable); }
function handleIncrementalSync() { alert(unavailable); }
function handleSyncStatus() { alert(unavailable); }
export { syncWithEMarcas, fetchProcessStatus, updateProcessFromEMarcas, renderSyncPanel, handleFullSync, handleIncrementalSync, handleSyncStatus, E_MARCAS_BASE_URL };
