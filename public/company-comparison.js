import { escapeHtml } from './utils.js?v=2026.12.01';
import { normalizeCnpj, formatCnpj } from './cnpj.js';

const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(value||'')?value.split('-').reverse().join('/'):'Não informada';
function source(value,label){try{const u=new URL(value);if(u.protocol!=='https:'||!['busca.inpi.gov.br','revistas.inpi.gov.br','www.planalto.gov.br','manualdemarcas.inpi.gov.br','marcas.app'].includes(u.hostname))return'';return `<a href="${escapeHtml(u.href)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)} ↗</a>`;}catch{return'';}}
function processTable(processes){return `<div class="table-wrap"><table><thead><tr><th>Processo e marca</th><th>Situação e titular</th><th>Classe / especificação</th><th>Datas</th></tr></thead><tbody>${processes.map(p=>`<tr><td>${escapeHtml(p.number)}<br><strong>${escapeHtml(p.brand)}</strong><br>${source(p.source?.url,p.source?.name||'Fonte')}</td><td>${escapeHtml(p.status)}<br>${escapeHtml(p.holders)}${p.ownershipNeedsReview?'<br>Vínculo com o CNPJ exige revisão.':''}</td><td>Nice: ${escapeHtml((p.classes||[]).join(', ')||'Não informada')}${p.legacyClasses?.length?`<br>Nacional antiga: ${escapeHtml(p.legacyClasses.join(', '))}`:''}<br>${escapeHtml(p.specification||'Especificação não disponível nesta captura.')}</td><td>Depósito: ${date(p.filingDate)}<br>Concessão: ${date(p.registrationDate)}<br>Vigência: ${date(p.expiryDate)}</td></tr>`).join('')}</tbody></table></div>`;}
export function renderComparison(report){return `<section class="comparison-report">
  <h2>Relatório comparativo de marcas</h2><p>Gerado em ${date(report.generatedAt?.slice(0,10))} · ${escapeHtml(report.focus?`Foco: ${report.focus}`:'Portfólios consultados')}</p>
  ${report.userContext?`<h3>Contexto informado</h3><p>${escapeHtml(report.userContext)}</p><p class="subtle">Informação fornecida para a análise; não é conclusão do INPI.</p>`:''}
  ${report.companies.map((c,i)=>`<section><h3>Empresa ${i+1} · ${escapeHtml(formatCnpj(c.document))}</h3><p>${c.results.length} processo(s) disponível(is); ${c.selected.length} na seleção. Consulta oficial ${c.sourceQueryCompleted?'concluída':'ainda parcial ou pendente'}.</p><p>${Object.entries(c.statusCounts).map(([s,n])=>`${escapeHtml(s)}: ${n}`).join(' · ')}</p>${processTable(c.results)}<h4>Andamentos dos processos selecionados</h4>${!c.selected.length?'<p>Nenhum processo com o termo selecionado foi localizado para este CNPJ nesta consulta. Verifique titular diverso, licenciamento, cessão ou outra relação documentada.</p>':c.selected.map(p=>`<details><summary>${escapeHtml(p.number)} · ${escapeHtml(p.brand)}</summary><ol>${(p.timeline||[]).map(h=>`<li>${date(h.publication_date)} · RPI ${escapeHtml(h.rpi)} · ${escapeHtml(h.dispatch_name)}<p>${escapeHtml(h.complementary_text||'')}</p>${source(h.sourceUrl,'Publicação')}</li>`).join('')}</ol></details>`).join('')}</section>`).join('')}
  ${report.administrativeLinks?.length?`<h3>Decisões históricas com anterioridades citadas</h3><ul>${report.administrativeLinks.map(e=>`<li>Processo ${escapeHtml(e.process)} · RPI ${escapeHtml(e.rpi)} · ${date(e.publicationDate)} · Referências: ${escapeHtml(e.referencedNumbers.join(', '))}. ${escapeHtml(e.text)}</li>`).join('')}</ul>`:''}
  <h3>Pontos para análise</h3><ul>${report.conclusions.map(s=>`<li>${escapeHtml(s)}</li>`).join('')}</ul>
  ${report.matches.length?`<h3>Aproximações encontradas</h3><ul>${report.matches.map(m=>`<li>${escapeHtml(m.left)} × ${escapeHtml(m.right)}: ${escapeHtml(m.assessment)}</li>`).join('')}</ul>`:''}
  <h3>Processos de terceiros citados nos despachos</h3>${!report.citedProcesses.length?'<p>Nenhum identificado na seleção disponível.</p>':report.citedProcesses.map(r=>r.process?`<article><h4>${escapeHtml(r.number)} · ${escapeHtml(r.process.brand)}</h4><p>Titular: ${escapeHtml(r.process.holders)} · ${escapeHtml(r.process.status)}<br>Depósito: ${date(r.process.filingDate)} · Vigência: ${date(r.process.expiryDate)}<br>Especificação: ${escapeHtml(r.process.specification||'Não informada')}</p><p>${source(r.process.source?.url,'Ficha oficial')}</p><p>O processo não é atribuído automaticamente a nenhuma das empresas comparadas.</p></article>`:`<p>${escapeHtml(r.number)}: ficha referenciada ainda não confirmada.</p>`).join('')}
  <h3>Cobertura e limites</h3><ul>${report.limitations.map(s=>`<li>${escapeHtml(s)}</li>`).join('')}</ul>
  <h3>Referências</h3><ul>${report.legalSources.map(s=>`<li>${source(s.url,s.name)}</li>`).join('')}</ul>
  <p class="subtle">Dados consultados em nuvem. Relatório explicativo sem inferência de IA paga.</p>
</section>`;}
export function comparisonDocument(report){return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Relatório comparativo de marcas - MarcaFlow</title><style>body{font:15px/1.55 system-ui,sans-serif;color:#172033;max-width:1100px;margin:36px auto;padding:0 24px}h2{color:#492b86}h3{margin-top:30px}table{width:100%;border-collapse:collapse;font-size:12px}td,th{border:1px solid #ccd2df;text-align:left;vertical-align:top;padding:9px;overflow-wrap:anywhere}th{background:#f0edf8}a{color:#49318b}.subtle{color:#566174}.table-wrap{overflow-x:auto}@media print{body{margin:0;padding:0;font-size:11px}table{font-size:9px}tr{break-inside:avoid}h3,h4{break-after:avoid}a{color:inherit}details{display:block}details>*{display:block!important}}</style>${renderComparison(report)}</html>`;}
let generation=0;
export async function handleCompanyComparison(event){
  event.preventDefault();const id=++generation,form=event.currentTarget,values=new FormData(form),documents=['leftCnpj','rightCnpj'].map(key=>normalizeCnpj(values.get(key))),container=document.getElementById('company-comparison-result');
  if(documents.some(d=>!d)||documents[0]===documents[1]){container.textContent='Informe dois CNPJs válidos e distintos.';return;}
  container.innerHTML='<p role="status">Consultando as duas empresas no INPI. A descoberta continua em nuvem se você fechar a página...</p>';
  try{
    const token=await window.marcaFlowCloud?.getIdToken?.();if(!token)throw new Error('Entre na sua conta para comparar as empresas.');
    const call=async(path,body)=>{const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${token}`},body:JSON.stringify(body),signal:AbortSignal.timeout(40000)});const j=await r.json();if(!r.ok)throw new Error(j.error||'Consulta temporariamente indisponível.');return j;};
    for(let attempt=0;attempt<31;attempt++){
      const snapshots=await Promise.all(documents.map(cnpj=>call('/api/inpi-search',{cnpj})));
      if(id!==generation||!container.isConnected)return;
      if(snapshots.every(s=>s.lookup?.queryCompleted))break;
      if(snapshots.some(s=>['paused-budget','waiting-retry'].includes(s.lookup?.status)))break;
      if(attempt<30)await new Promise(resolve=>setTimeout(resolve,3000));
    }
    let report;
    for(let attempt=0;attempt<3;attempt++){try{report=await call('/api/inpi-compare',{documents,focus:String(values.get('focus')||''),context:String(values.get('context')||'')});break;}catch(error){if(attempt===2)throw error;await new Promise(resolve=>setTimeout(resolve,1500));}}
    if(id!==generation||!container.isConnected)return;
    container.innerHTML=`<div class="page-actions"><button type="button" class="secondary-button" id="download-company-report">Baixar relatório (HTML)</button></div>${renderComparison(report)}`;
    container.querySelector('#download-company-report').addEventListener('click',()=>{const url=URL.createObjectURL(new Blob([comparisonDocument(report)],{type:'text/html;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download=`relatorio-marcas-${report.generatedAt.slice(0,10)}.html`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);});
  }catch(error){if(id===generation&&container.isConnected)container.innerHTML=`<p class="notice" role="alert">${escapeHtml(error.message)} A descoberta já iniciada continua em nuvem.</p>`;}
}
