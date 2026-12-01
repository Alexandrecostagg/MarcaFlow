import { emptyWorkspace } from '../../public/workspace.js';

export function portfolioFixture({ clients = 500, processes = 1000 } = {}) {
  const workspace = emptyWorkspace();
  workspace.clients = Array.from({ length: clients }, (_, index) => ({ id: `synthetic-c-${index}`, name: `Titular Sintético ${String(index).padStart(4, '0')}`, document: `SINTETICO-${index}`, profile: 'MEI', discountCategory: 'nao_elegivel' }));
  workspace.processes = Array.from({ length: processes }, (_, index) => ({ id: `synthetic-p-${index}`, clientId: workspace.clients[index % clients].id, brand: `Marca Sintética ${String(index).padStart(4, '0')}`, number: '', classes: index % 3 === 0 ? '25, 35' : '35', status: index % 2 === 0 ? 'Preparação' : 'Registrado', flowStage: index % 2 === 0 ? 'Busca prévia' : 'Registro', nextAction: 'Conferir dados sintéticos', internalDeadline: '', legalDeadline: '' }));
  return workspace;
}
