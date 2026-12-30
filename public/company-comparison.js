import {bindReportWatch} from './rpi-center.js';
import { escapeHtml as esc } from './utils.js?v=2026.12.01';
import { comparisonDocuments, comparisonError, MAX_COMPANIES } from './cnpj.js';
import { sections, safeSource, companyNames } from './comparison-content.js';

const styles = `
.comparison-report{color:#142f43;line-height:1.5;font-size:17px;overflow-wrap:anywhere}
.comparison-report h2{font-size:1.55em}
.comparison-report h3{font-size:1.3em;margin:1.5em 0 .5em}
.comparison-report h4{font-size:1.06em;margin:0 0 .4em;color:#006b61}
.comparison-report article{border-bottom:1px solid #cbd9e1;padding:1em 0;display:flow-root;break-inside:avoid}
.comparison-report p{font-size:inherit;line-height:inherit;margin:.3em 0}
.comparison-report img{float:right;width:160px;max-width:40%;height:auto;margin:0 0 12px 12px}
.comparison-report a{color:#145989;text-decoration:underline}
.comparison-report nav{display:flex;flex-wrap:wrap;gap:8px 18px;padding:.7em 0}
.comparison-report h3{scroll-margin-top:100px}
.comparison-report article.mf-overview{background:#12384a;border-radius:12px;color:white;padding:1.2em}
.comparison-report .mf-overview p,.comparison-report .mf-overview h4{color:white}
.comparison-report .mf-overview h4{font-size:1.5em}
.comparison-report .mf-risk{border-left:5px solid #52687d;padding:1em;margin:1em 0;background:#f5f8fa;border-radius:6px}
.comparison-report .mf-high{border-color:#ab2838}.comparison-report .mf-mid{border-color:#b55016}.comparison-report .mf-watch{border-color:#aa7600}
.comparison-report .mf-risk p:nth-child(2){font-weight:bold}
.comparison-report [data-event]{margin-left:8px;border-left:2px solid #96c6c0;padding-left:20px;position:relative}
.comparison-report [data-event]::before{content:"";position:absolute;left:-7px;top:1.45em;width:12px;height:12px;border-radius:50%;background:#006b61}
.comparison-report [hidden]{display:none}
.mf-filter{display:flex;align-items:end;flex-wrap:wrap;gap:12px;background:#edf5f6;padding:16px;border-radius:10px}
.mf-filter label{flex:1 1 170px;min-width:0;max-width:100%}
.mf-filter select,.mf-filter input{display:block;width:100%;box-sizing:border-box}
.mf-filter output{flex-basis:100%;font-size:.9em}
@media print{.mf-filter,.comparison-report nav{display:none}.comparison-report [data-event][hidden]{display:block}.comparison-report .mf-overview p,.comparison-report .mf-overview h4{color:black}.comparison-report{font-size:14.5pt}.comparison-report h3{break-after:avoid}}`;

function investigationTools(report){
  if(!report.investigation)return '';
  const companies=companyNames(report.companies).map((name,i)=>
    `<option value="${i}">${esc(name)}</option>`);
  const types=['Depósito','Concessão','Publicação','Vigência'];
  return `<div class="mf-filter">
    <label>Empresa<select data-filter="company"><option value="">Todas as empresas</option>${companies.join('')}</select></label>
    <label>Marco<select data-filter="type"><option value="">Todos os marcos</option>${types.map(s=>`<option>${s}</option>`).join('')}</select></label>
    <label>Processo<input type="search" data-filter="process" placeholder="Número do processo" maxlength="16"></label>
    <button type="button" class="secondary-button" data-clear>Limpar filtros</button>
    <output aria-live="polite"></output>
  </div>`;
}

export function bindInvestigation(container) {
  const filters=container.querySelector('.mf-filter');
  if(!filters)return;
  const events=[...container.querySelectorAll('[data-event]')];
  const read=name=>filters.querySelector('[data-filter="'+name+'"]').value;
  function apply(){
    const company=read('company'),type=read('type'),process=read('process').replace(/[.\s-]/g,'');
    let shown=0;
    for(const row of events){
      const d=row.dataset;
      row.hidden=Boolean((company&&company!==d.company)||(type&&type!==d.event)||!d.process.includes(process));
      if(!row.hidden)shown++;
    }
    filters.querySelector('output').textContent=shown+' de '+events.length+' eventos · filtros somente na tela';
  }
  filters.addEventListener('input',apply);
  filters.addEventListener('change',apply);
  filters.querySelector('[data-clear]').addEventListener('click',()=>{
    filters.querySelectorAll('[data-filter]').forEach(el=>{el.value='';});
    apply();
  });
  apply();
}

export function renderComparison(report,interactive=false){
  let section=0;
  const links=[];
  const blocks=sections(report).map(b=>{
    if(b.heading){
      const id='mf-part-'+(++section);
      if(['Classificação de risco','Resumo por titular','Possíveis conflitos e decisões','Linha do tempo','Cobertura e fontes'].includes(b.title))
        links.push(`<a href="#${id}">${esc(b.title)}</a>`);
      return `<h3 tabindex="-1" id="${id}">${esc(b.title)}</h3>`;
    }
    const img=b.image&&/^[A-Za-z0-9+/]+=*$/.test(b.image)?`<img src="data:image/jpeg;base64,${b.image}" alt="Arte do INPI para ${esc(b.title)}">`:'';
    const url=safeSource(b.link);
    const e=b.event;
    const attrs=e?` data-event="${esc(e.type)}" data-company="${e.company}" data-process="${esc(e.number)}"`:'';
    const style=b.overview?'mf-overview':b.risk?'mf-risk '+(b.score===null?'mf-review':b.score>=75?'mf-high':b.score>=50?'mf-mid':'mf-watch'):'';
    const tools=interactive&&b.timelineSummary?investigationTools(report):'';
    return `<article class="${style}"${attrs}>${img}<h4>${esc(b.title)}</h4>${b.lines.map(s=>`<p>${esc(s)}</p>`).join('')}${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Consultar fonte ↗</a>`:''}</article>${tools}`;
  });
  const nav=report.investigation?`<nav aria-label="Seções da investigação">${links.join('')}</nav>`:'';
  return `<style>${styles}</style><section class="comparison-report"><h2>Relatório comparativo de marcas</h2>${nav}${blocks.join('')}</section>`;
}
export function comparisonDocument(report){
  return `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Relatório de marcas | MarcaFlow</title><body style="max-width:980px;margin:32px auto;padding:0 20px">${renderComparison(report)}</body></html>`;
}
function download(blob,file){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download=file;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
}
function show(container,report){
  const name='relatorio-marcas-'+report.generatedAt.slice(0,10);
  container.innerHTML=`<div class="page-actions">${report.pdf?'<button type="button" class="primary-button" id="download-company-pdf">Baixar PDF</button>':''}<button type="button" class="secondary-button" id="download-company-report">Baixar HTML</button></div><details class="watch-create" data-report-watch></details>${renderComparison(report,true)}`;
  if(report.availableUntil){
    const note=document.createElement('p');
    note.className='subtle';
    note.textContent='Cópia na nuvem disponível até '+new Date(report.availableUntil).toLocaleString('pt-BR')+'. Baixe o PDF ou HTML antes de sair desta página.';
    container.querySelector('.page-actions').after(note);
  }
  bindInvestigation(container);
  bindReportWatch(container,report);
  container.querySelector('#download-company-pdf')?.addEventListener('click',()=>{
    const bytes=Uint8Array.from(atob(report.pdf),c=>c.charCodeAt(0));
    download(new Blob([bytes],{type:'application/pdf'}),name+'.pdf');
  });
  container.querySelector('#download-company-report').addEventListener('click',()=>{
    download(new Blob([comparisonDocument(report)],{type:'text/html;charset=utf-8'}),name+'.html');
  });
}
export function bindComparison(form){
  if(!form)return;
  const fields=form.querySelector('#company-documents'),add=form.querySelector('#add-company'),remove=form.querySelector('#remove-company');
  const container=document.getElementById('company-comparison-result');
  function resize(delta){
    const n=fields.childElementCount+delta;
    if(n<2||n>MAX_COMPANIES)return;
    if(delta<0)fields.lastElementChild.remove();
    else{
      fields.insertAdjacentHTML('beforeend',`<label><span>CNPJ da empresa ${n}</span><input required name="company${n}" maxlength="18" autocomplete="off" /></label>`);
      fields.lastElementChild.querySelector('input').focus();
    }
    add.disabled=n===MAX_COMPANIES;remove.hidden=n===2;
  }
  add.addEventListener('click',()=>resize(1));
  remove.addEventListener('click',()=>resize(-1));
  let generation=0;
  async function run(action){
    const id=++generation,body={action};
    if(action==='generate'){
      body.documents=comparisonDocuments([...fields.querySelectorAll('input')].map(el=>el.value));
      if(!body.documents){container.textContent=comparisonError;return;}
      body.focus=form.elements.namedItem('focus').value;
      body.context=form.elements.namedItem('context').value;
    }
    container.textContent='Consultando o MarcaFlow…';
    try{
      const token=await window.marcaFlowCloud?.getIdToken?.();
      if(!token)throw new Error('Entre na sua conta para comparar as empresas.');
      for(let i=0;i<33&&id===generation&&container.isConnected;i++){
        const response=await fetch('/api/inpi-compare',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(i?{action:'latest'}:body),signal:AbortSignal.timeout(35000)});
        const data=await response.json();
        if(id!==generation||!container.isConnected)return;
        if(!response.ok)throw new Error(data.error||'Não foi possível consultar o relatório.');
        if(!data.pending){show(container,data);return;}
        const ready=data.progress.filter(x=>x.queryCompleted).length;
        container.textContent=`Relatório em preparo na nuvem. ${ready} de ${data.progress.length} consultas concluídas. Você pode voltar e abrir o último relatório.`;
        await new Promise(resolve=>setTimeout(resolve,6500));
      }
    }catch(error){
      if(id===generation&&container.isConnected)container.textContent=error.message;
    }
  }
  form.addEventListener('submit',event=>{event.preventDefault();run('generate');});
  form.querySelector('#latest-company-report').addEventListener('click',()=>run('latest'));
}
