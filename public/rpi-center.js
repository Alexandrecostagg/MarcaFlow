import { escapeHtml as esc } from './utils.js?v=2026.12.01';
import { appState } from './app-state.js?v=2026.12.01';

const date=value=>/^\d{4}-\d{2}-\d{2}$/.test(value)?value.split('-').reverse().join('/'):'a confirmar';
const kinds={movement:'Movimentação',similar:'Marca semelhante',application:'Novo pedido semelhante',citation:'Citação em despacho',expiry:'Vigência'};
const title=w=>w.brand||'Processos '+w.numbers.join(', ');
const pdf=rpi=>/^\d{4}$/.test(rpi)?`<a href="https://revistas.inpi.gov.br/pdf/Marcas${rpi}.pdf" target="_blank" rel="noopener noreferrer">RPI ${rpi} ↗</a>`:'';
const parts=text=>text.trim().split(/[,;\s]+/).filter(Boolean);
const identity=()=>window.marcaFlowCloud?.auth?.currentUser?.uid;

export async function watchApi(body){
  const owner=identity();
  const token=await window.marcaFlowCloud?.getIdToken?.();
  if(!token||identity()!==owner)throw new Error('Entre na sua conta para consultar a central da RPI.');
  const response=await fetch('/api/inpi-watches',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},
    body:JSON.stringify(body),signal:AbortSignal.timeout(18000)});
  const result=await response.json();
  if(identity()!==owner)throw new Error('A conta mudou. Abra a central novamente.');
  if(!response.ok)throw new Error(result.error||'Não foi possível consultar os alertas.');
  return result;
}

export function watchForm(rule={}){
  const numbers=rule.numbers||[];
  return `<form class="agent-form watch-form">
    <div class="form-grid">
      <label><span>Nome da marca</span><input name="brand" maxlength="100" value="${esc(rule.brand)}" placeholder="Nome completo ou termo distintivo"></label>
      <label><span>Classes de Nice para priorizar</span><input name="classes" value="${esc(rule.classes?.join(', '))}" placeholder="Ex. 30, 35"></label>
    </div>
    <label><span>Processos acompanhados · até 20</span><textarea rows="2" name="numbers" placeholder="Números de nove dígitos separados por vírgula">${esc(numbers.join(', '))}</textarea></label>
    <p class="subtle">Informe uma marca ou processos. A busca por nome inclui outras classes. O acompanhamento começa na próxima edição ainda sem processamento. As vigências dependem das datas oficiais disponíveis.</p>
    <div><button class="primary-button" type="submit">Ativar monitoramento</button></div>
    <output role="status"></output>
  </form>`;
}

function bindForm(form,onSave){
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    const button=form.querySelector('button'),status=form.querySelector('output');
    const value=key=>form.elements.namedItem(key).value;
    button.disabled=true;status.textContent='Salvando na nuvem…';
    try{
      const result=await watchApi({action:'create',brand:value('brand'),classes:parts(value('classes')).map(n=>n.replace(/^0+(?=\d)/,'')),
        numbers:parts(value('numbers')).map(n=>n.replaceAll('.',''))});
      if(!form.isConnected)return;
      status.textContent=result.duplicate?'Já cadastrado. Confira o estado em Alertas.':'Monitoramento ativado na nuvem. Acompanhe em Alertas.';
      onSave?.(result);
    }catch(error){status.textContent=error.message;}
    finally{button.disabled=false;}
  });
}

export function bindReportWatch(container,report){
  const records=report.companies.flatMap(c=>c.selected||[]);
  const numbers=[...new Set(records.map(p=>p.number).filter(n=>/^\d{9}$/.test(n)))];
  const nice=[...new Set(records.flatMap(p=>p.classes||[]).map(Number).filter(n=>n>=1&&n<=45))];
  const area=container.querySelector('[data-report-watch]');
  area.innerHTML=`<summary>Monitorar esta investigação na RPI</summary>
    <p>Confira os processos selecionados e as classes antes de ativar. O monitoramento continua após a expiração do relatório.</p>
    ${numbers.length>20?'<p class="notice">Selecione até 20 processos de cada vez. Divida a seleção em mais de um monitoramento.</p>':''}
    ${watchForm({brand:report.focus,numbers,classes:nice})}`;
  bindForm(area.querySelector('form'),result=>updateBadge(result.unread));
}

// Um link de preparação só preenche o formulário. Nenhuma inscrição é automática.
export function prepareWatchLink(){
  const hash=window.location.hash;
  if(!hash.startsWith('#monitorar=')||hash.length>1500)return;
  const params=new URLSearchParams(hash.slice(1));
  const brand=params.get('monitorar').slice(0,100);
  const numbers=parts(params.get('processos')||'');
  const classes=parts(params.get('classes')||'');
  if(numbers.length>20||numbers.some(n=>!/^\d{9}$/.test(n))||classes.some(n=>!/^\d{1,2}$/.test(n)))return;
  appState.watchDraft={brand,numbers,classes};
  appState.view='alerts';
  if(appState.cloudUser)window.history.replaceState(null,'',window.location.pathname+window.location.search);
}

export function centerView(){
  return `<article class="panel rpi-center" id="rpi-center">
    <div class="panel-header"><div><h3>Central de alertas da RPI</h3>
    <p>Monitoramento em nuvem · movimentações, nomes semelhantes e vigências</p></div>
    <button type="button" class="secondary-button" data-action="list">Atualizar</button></div>
    <div class="panel-body">
      <p data-live role="status">Consultando a central…</p>
      <details class="watch-create" ${appState.watchDraft?'open':''}><summary>Novo monitoramento</summary>
        ${appState.watchDraft?'<p>Revise a seleção do link. O acompanhamento só começa ao ativar.</p>':''}
        ${watchForm(appState.watchDraft||{})}</details>
      <div data-inbox></div>
      <p class="subtle">Avisos privados nesta central. Confira os atos e as datas nas fontes oficiais. As configurações de prazos da carteira abaixo são independentes.</p>
    </div>
  </article>`;
}
function card(w){
  return `<div class="watch-card">
    <div><strong>${esc(title(w))}</strong> · ${w.paused?'Pausado':'Ativo após a RPI '+esc(w.afterRpi)}
    <p>${w.numbers.length?esc(w.numbers.join(', ')):'Apenas nome'} · ${w.classes.length?'Nice '+esc(w.classes.join(', ')):'Todas as classes'}</p></div>
    <div class="page-actions">
      <button type="button" class="secondary-button" data-action="${w.paused?'resume':'pause'}" data-id="${esc(w.id)}">${w.paused?'Retomar':'Pausar'}</button>
      <button type="button" class="text-button" data-action="remove" data-id="${esc(w.id)}">Remover</button>
    </div>
    ${w.dropped?`<p class="notice">Limite de exibição atingido. ${w.dropped} ocorrências fora da lista. Consulte a RPI.</p>`:''}
    ${Object.keys(w.expiries||{}).length?`<details><summary>Vigências acompanhadas · ${Object.keys(w.expiries||{}).length}</summary>
      ${Object.entries(w.expiries).map(([number,e])=>`<p>${esc(number)} · ${esc(e.brand)} · ${date(e.date)}</p>`).join('')}</details>`:''}
    ${w.history.length?`<details><summary>Histórico de referência · último ato de cada ficha disponível</summary>
      ${w.history.map(e=>`<p>${date(e.date)} · ${esc(e.number)} · ${esc(e.title)} ${pdf(e.rpi)}</p>`).join('')}</details>`:''}
  </div>`;
}

function eventCard({w,e}){
  return `<article class="watch-event ${e.read?'is-read':''}">
    <div class="watch-meta">${e.read?'Lido':'Novo'} · ${kinds[e.kind]} · ${esc(e.priority)} · ${date(e.date)} ${pdf(e.rpi)}</div>
    <h4>${esc(e.brand||'Processo publicado')} · ${esc(e.number)}</h4>
    <p>${esc(e.title)}${e.expiry?' · Vigência indicada até '+date(e.expiry):''}</p>
    ${e.references?.length?`<p>Processos citados no despacho · ${esc(e.references.join(', '))}</p>`:''}
    ${e.holder?`<p>${esc(e.holder)}</p>`:''}
    <p class="subtle">${esc(title(w))}${e.reason?' · '+esc(e.reason):''}${e.classes?.length?' · Nice '+esc(e.classes.join(', ')):''}${e.related?' · Classe igual ou afim':''}</p>
    <button class="text-button" type="button" data-id="${esc(w.id)}" data-action="${e.read?'unread':'read'}" data-key="${esc(e.key)}">Marcar como ${e.read?'não lido':'lido'}</button>
  </article>`;
}

function updateBadge(unread){
  appState.rpiUnread=unread;
  const badge=document.getElementById('alert-count');
  if(badge)badge.textContent=Number(badge.dataset.deadlines||0)+unread;
}
export async function loadWatchCount(user){
  if(!user?.uid||user.uid!==identity())return;
  try{
    const result=await watchApi({action:'count'});
    if(appState.cloudUser?.uid===user.uid)updateBadge(result.unread);
  }catch{ /* A central informa falhas ao abrir. Não interrompe o carregamento da carteira. */ }
}

export function bindCenter(root){
  if(!root)return;
  const target=root.querySelector('[data-inbox]'),status=root.querySelector('[data-live]');
  let request=0,kind='',onlyNew=false,selected='',data;
  function filter(){
    const events=data.watches.flatMap(w=>w.events.map(e=>({w,e}))).filter(({w,e})=>
      (!onlyNew||!e.read)&&(!kind||e.kind===kind)&&(!selected||w.id===selected));
    events.sort((a,b)=>b.e.date.localeCompare(a.e.date)||Number(a.e.read)-Number(b.e.read));
    root.querySelector('[data-items]').innerHTML=events.map(eventCard).join('')||
      '<p class="empty">Nenhum aviso para estes filtros.</p>';
  }
  function show(result){
    data=result;updateBadge(result.unread);
    const last=result.lastCheck?new Date(result.lastCheck).toLocaleString('pt-BR'):'aguardando confirmação';
    status.textContent='';
    if(!result.watches.some(w=>w.id===selected))selected='';
    target.innerHTML=`<div class="watch-summary">
      <div><strong>${result.unread}</strong> não lidos</div><div><strong>${result.watches.filter(w=>!w.paused).length}</strong> ativos</div>
      <div>Última RPI <strong>${esc(result.lastRpi)}</strong></div>
      <div>Última verificação<br>${esc(last)}</div></div>
      ${result.delayed||result.pending?`<p class="notice">Atualização pendente${result.pending?' · RPI '+esc(result.pending)+' em preparação':''}. A central usa a última edição confirmada.</p>`:''}
      ${result.watches.map(card).join('')||'<p>Nenhum monitoramento nesta conta. Cadastre uma marca acima ou abra uma investigação.</p>'}
      <div class="watch-filters">
        <label>Monitoramento<select name="watch"><option value="">Todos</option>${result.watches.map(w=>`<option value="${esc(w.id)}">${esc(title(w))}</option>`).join('')}</select></label>
        <label>Tipo<select name="kind"><option value="">Todos os avisos</option>${Object.entries(kinds).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
        <label><input type="checkbox" name="onlyNew"> Só não lidos</label></div>
      <div data-items></div>`;
    target.querySelector('[name=watch]').value=selected;
    target.querySelector('[name=kind]').value=kind;
    target.querySelector('[name=onlyNew]').checked=onlyNew;
    filter();
  }
  async function run(body){
    const version=++request;
    status.textContent='Atualizando a central…';
    try{
      const result=await watchApi(body);
      if(version===request&&root.isConnected)show(result);
    }catch(error){if(version===request)status.textContent=error.message;}
  }
  target.addEventListener('change',()=>{
    selected=target.querySelector('[name=watch]').value;kind=target.querySelector('[name=kind]').value;
    onlyNew=target.querySelector('[name=onlyNew]').checked;filter();
  });
  root.addEventListener('click',event=>{
    const button=event.target.closest('[data-action]');if(!button)return;
    const {action,id,key}=button.dataset;
    if(action==='remove'&&!window.confirm('Remover este monitoramento e seus avisos da central?'))return;
    run({action,id,key});
  });
  bindForm(root.querySelector('form'),result=>{
    request++;appState.watchDraft=null;
    show(result);
  });
  root.addEventListener('rpi-refresh',()=>{
    if(!status.textContent)run({action:'list'});
  });
  run({action:'list'});
}

// Só atualiza a tela visível. O alarme do catálogo funciona mesmo com a aba fechada.
export function refreshVisibleCenter(){
  if(document.visibilityState!=='visible'||!identity())return;
  const root=document.getElementById('rpi-center');
  if(root)root.dispatchEvent(new CustomEvent('rpi-refresh'));
  else void loadWatchCount(appState.cloudUser);
}
