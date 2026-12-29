import { escapeHtml as esc } from './utils.js?v=2026.12.01';
import { comparisonDocuments, comparisonError, MAX_COMPANIES } from './cnpj.js';
import { sections, safeSource } from './comparison-content.js';

const styles = `
.comparison-report{color:#142f43;line-height:1.5;font-size:17px;overflow-wrap:anywhere}
.comparison-report h2{font-size:1.55em}
.comparison-report h3{font-size:1.3em;margin:1.5em 0 .5em}
.comparison-report h4{font-size:1.06em;margin:0 0 .4em;color:#006b61}
.comparison-report article{border-bottom:1px solid #cbd9e1;padding:1em 0;display:flow-root;break-inside:avoid}
.comparison-report p{font-size:inherit;line-height:inherit;margin:.3em 0}
.comparison-report img{float:right;width:160px;max-width:40%;height:auto;margin:0 0 12px 12px}
.comparison-report a{color:#145989;text-decoration:underline}
@media print{.comparison-report{font-size:14.5pt}.comparison-report h3{break-after:avoid}}`;

export function renderComparison(report){
  const blocks=sections(report).map(b=>{
    if(b.heading)return `<h3>${esc(b.title)}</h3>`;
    const img=b.image&&/^[A-Za-z0-9+/]+=*$/.test(b.image)?`<img src="data:image/jpeg;base64,${b.image}" alt="Arte do INPI para ${esc(b.title)}">`:'';
    const url=safeSource(b.link);
    return `<article>${img}<h4>${esc(b.title)}</h4>${b.lines.map(s=>`<p>${esc(s)}</p>`).join('')}${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">Consultar fonte ↗</a>`:''}</article>`;
  });
  return `<style>${styles}</style><section class="comparison-report"><h2>Relatório comparativo de marcas</h2>${blocks.join('')}</section>`;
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
  container.innerHTML=`<div class="page-actions">${report.pdf?'<button type="button" class="primary-button" id="download-company-pdf">Baixar PDF</button>':''}<button type="button" class="secondary-button" id="download-company-report">Baixar HTML</button></div>${renderComparison(report)}`;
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
