import { normalizeCnpj, formatCnpj } from './cnpj.js';
import { escapeHtml } from './utils.js?v=2026.12.01';

const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? value.split('-').reverse().join('/') : 'Não informada';
const lookupLabel=value=>({'queued':'Preparando consulta','running':'Buscando processos','waiting-retry':'Aguardando a fonte oficial','paused-budget':'Aguardando a renovação da franquia'}[value]||'Consulta em andamento');
function link(value, label) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !['marcas.app', 'revistas.inpi.gov.br', 'trademarkiq.com.br','busca.inpi.gov.br'].includes(url.hostname)) return '';
    return `<a href="${escapeHtml(url.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)} ↗</a>`;
  } catch { return ''; }
}
export function renderOwnerResults(payload) {
  const results = Array.isArray(payload.results) ? payload.results.slice(0, 30) : [];
  return `<div class="proposal-summary">
    <span class="badge violet">Consulta por CNPJ em nuvem</span>
    <h3>${escapeHtml(formatCnpj(payload.document))}</h3>
    <p role="status">${results.length} processo(s) localizado(s) nesta página.</p>
    ${payload.lookup?.queryCompleted ? `<p class="notice quiet">Consulta pública do INPI concluída: ${payload.lookup.discovered} processo(s) localizado(s), conferência em ${date(payload.lookup.checkedAt?.slice(0,10))}. A RPI é o veículo oficial dos atos. A pesquisa não abrange patentes ou processos não publicados.</p>` : `<p class="notice quiet">${payload.lookup?.status && payload.lookup.status!=='not-requested' ? `${lookupLabel(payload.lookup.status)}. ${payload.lookup.discovered||0} processo(s) conferido(s). ${escapeHtml(payload.lookup.lastError||'A busca continua em nuvem mesmo que você feche esta página.')}` : 'A consulta reúne vínculos conhecidos e edições importadas da RPI. Pode haver outros processos ou movimentações. Dados de catálogo público complementar precisam de confirmação no INPI.'}</p>`}
    ${!results.length ? `<div class="empty">${payload.lookup?.queryCompleted ? 'O INPI não retornou processos para este CNPJ na consulta realizada.' : 'Nenhum vínculo disponível para este CNPJ no catálogo atual. Isso não comprova ausência de registros no INPI.'}</div>` : ''}
    ${results.map(item => `<article class="panel owner-process" style="margin-top:15px">
      <div class="panel-body">
        <h3>${escapeHtml(item.brand || 'Marca não informada')} · ${escapeHtml(item.number)}</h3>
        <p><strong>Titular informado:</strong> ${escapeHtml(item.holders || 'Não informado')}<br>CNPJ vinculado: ${escapeHtml(formatCnpj(item.ownerDocument))}</p>
        ${item.ownershipNeedsReview ? '<p class="notice">O titular da RPI importada diverge do vínculo por CNPJ. Confirme a titularidade atual no INPI.</p>' : ''}
        <p><strong>Situação reportada:</strong> ${escapeHtml(item.status || 'Não informada')} · ${escapeHtml(item.statusSource || 'Fonte não informada')}</p>
        <p>Apresentação: ${escapeHtml(item.presentation || 'Não informada')} · Classes de Nice: ${escapeHtml((item.classes || []).join(', ') || 'Não informadas')}${item.legacyClasses?.length ? ` · Classificação nacional antiga: ${escapeHtml(item.legacyClasses.join(', '))}` : ''}</p>
        <p>Depósito: ${date(item.filingDate)} · Concessão: ${date(item.registrationDate)}<br><strong>Vigência informada até: ${date(item.expiryDate)}</strong>${item.expiryDate ? ` · ${escapeHtml(item.expirySource || '')}` : ''}</p>
        ${item.expiryNeedsReview ? '<p class="notice">A vigência informada já venceu. Verifique eventual prorrogação ou extinção na fonte oficial.</p>' : ''}
        ${item.specification ? `<p><strong>Produtos/serviços:</strong> ${escapeHtml(item.specification)}</p>` : ''}
        <details><summary>Andamento disponível (${(item.timeline || []).length})</summary>
          ${item.historyNote ? `<p>${escapeHtml(item.historyNote)}</p>` : ''}
          <ol>${(item.timeline || []).map(event => `<li>${date(event.publication_date)} · RPI ${escapeHtml(event.rpi)} · ${escapeHtml(event.dispatch_name)} ${escapeHtml(event.dispatch_code)}${event.complementary_text ? `<p>${escapeHtml(event.complementary_text)}</p>` : ''} ${link(event.sourceUrl, 'Fonte do andamento')}</li>`).join('')}</ol>
          <p class="subtle">O histórico disponível não permite excluir recurso ou movimentação ausente da cobertura.</p>
        </details>
        <p class="subtle">${link(item.source?.url, item.source?.name || 'Fonte')} · Consulta à fonte: ${date(item.source?.checkedAt?.slice(0, 10))}. ${item.officialConfirmed ? 'Dados conferidos na base pública do INPI; os atos são publicados na RPI.' : 'Confirmação oficial atual pendente.'}</p>
        ${item.stale || item.refreshWarning ? '<p class="notice">A fonte complementar está indisponível ou a conferência está atrasada. Exibindo a última consulta preservada.</p>' : ''}
        <details><summary>Fonte do vínculo com o CNPJ</summary><ul>${(item.ownershipEvidence || []).map(e => `<li>${link(e.url, e.note)}</li>`).join('')}</ul><p>Vínculo conferido em ${date(item.ownershipCheckedAt?.slice(0, 10))}.</p></details>
      </div>
    </article>`).join('')}
    ${payload.nextCursor ? '<button type="button" class="secondary-button" id="owner-next-page">Próxima página</button>' : ''}
  </div>`;
}
let requestId = 0;
export async function handleOwnerSearch(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const document = normalizeCnpj(new FormData(form).get('cnpj'));
  const container = window.document.getElementById('owner-search-result');
  const id = ++requestId;
  if (!document) { container.textContent = 'Informe um CNPJ válido, com seus dígitos verificadores.'; return; }
  const started=Date.now();
  async function load(after = '') {
    container.innerHTML = '<div class="empty" role="status">Consultando processos pelo CNPJ...</div>';
    try {
      const token = await window.marcaFlowCloud?.getIdToken?.();
      if (!token) throw new Error('Entre na sua conta para consultar os processos pelo CNPJ.');
      const response = await fetch('/api/inpi-search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ cnpj: document, after, limit: 30 }), signal: AbortSignal.timeout(15000) });
      const payload = await response.json();
      if (!response.ok || payload.fallback) throw new Error(payload.error || 'Consulta por CNPJ indisponível.');
      if (id !== requestId || !container.isConnected) return;
      container.innerHTML = renderOwnerResults(payload);
      container.querySelector('#owner-next-page')?.addEventListener('click', () => load(payload.nextCursor));
      if(!after&&['queued','running'].includes(payload.lookup?.status)&&Date.now()-started<90000)setTimeout(()=>{if(id===requestId&&container.isConnected)load();},3000);
    } catch (error) {
      if (id === requestId && container.isConnected) container.innerHTML = `<div class="notice" role="alert">${escapeHtml(error.message)}</div>`;
    }
  }
  await load();
}
