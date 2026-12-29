import { parse } from 'parse5';
import { clean, normalize } from './domain.js';

export const INPI_ORIGIN = 'https://busca.inpi.gov.br';
export const INPI_CONTROLLER = '/pePI/servlet/MarcasServletController';
const children = node => node.childNodes || [];
const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value || '';
function descendants(node, tag) { return children(node).flatMap(n => [...(n.tagName === tag ? [n] : []), ...descendants(n, tag)]); }
function visible(node) {
  if (['script', 'style'].includes(node.tagName) || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr(node, 'style'))) return '';
  return node.nodeName === '#text' ? node.value : children(node).map(visible).join(' ');
}
const text = node => clean(visible(node));
function page(html) {
  if (typeof html !== 'string' || html.length > 1500000) throw new Error('Página oficial acima do limite.');
  const root = parse(html), links = descendants(root, 'a').map(a => ({ text: text(a), href: attr(a, 'href') }));
  const rows = descendants(root, 'tr').map(tr => children(tr).filter(n => ['td', 'th'].includes(n.tagName))).filter(r => r.length);
  return { root, links, rows, summary: text(root) };
}
function date(value) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value || '');
  if (!m) return '';
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  if (new Date(iso + 'T00:00:00Z').toISOString().slice(0, 10) !== iso) throw new Error('Data oficial inválida.');
  return iso;
}
export function officialUrl(value) {
  const url = new URL(value, INPI_ORIGIN);
  if (url.origin !== INPI_ORIGIN || url.username || url.password || !url.pathname.startsWith('/pePI/') || url.hash) throw new Error('Destino fora da consulta pública do INPI.');
  const permitted = url.pathname === '/pePI/servlet/LoginController' ? url.searchParams.get('action') === 'login'
    : url.pathname === INPI_CONTROLLER && [null, 'searchNome', 'searchMarca', 'detail', 'nextPageMarca', 'nextPageNome'].includes(url.searchParams.get('Action'));
  if (!permitted) throw new Error('Rota oficial não autorizada.');
  return url.href;
}
export async function officialRequest(state, path, body, fetchImpl = fetch) {
  let url = officialUrl(path), method = body ? 'POST' : 'GET';
  const jar = { ...(state.cookies || {}) };
  for (let redirects = 0; redirects < 3; redirects++) {
    const response = await fetchImpl(url, { method, headers: { ...(Object.keys(jar).length ? { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } : {}), ...(method === 'POST' ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, ...(method === 'POST' ? { body: new URLSearchParams(body).toString() } : {}), redirect: 'manual', signal: AbortSignal.timeout(12000) });
    const cookies = response.headers.getSetCookie?.() || [response.headers.get('set-cookie')].filter(Boolean);
    for (const cookie of cookies) { const pair = cookie.split(';')[0], at = pair.indexOf('='); if (at > 0 && /^[A-Za-z0-9_-]+$/.test(pair.slice(0, at))) jar[pair.slice(0, at)] = pair.slice(at + 1); }
    if (Object.keys(jar).length > 8 || JSON.stringify(jar).length > 12000) throw new Error('Sessão pública acima do limite.');
    state.cookies = jar;
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location'); await response.body?.cancel();
      if (!location) throw new Error('Redirecionamento oficial incompleto.');
      url = officialUrl(new URL(location, url).href); method = 'GET'; continue;
    }
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Consulta oficial HTTP ${response.status}.`); }
    const reader = response.body?.getReader(); if (!reader) throw new Error('Consulta oficial sem corpo.');
    const decoder = new TextDecoder(/charset\s*=\s*utf-?8/i.test(response.headers.get('content-type') || '') ? 'utf-8' : 'windows-1252');
    let html = '', size = 0;
    try { while (true) { const { done, value } = await reader.read(); if (done) break; size += value.length; if (size > 1500000) throw new Error('Consulta oficial acima do limite.'); html += decoder.decode(value, { stream: true }); } html += decoder.decode(); }
    finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    return { html, url };
  }
  throw new Error('Consulta oficial com redirecionamentos excessivos.');
}
export function parseOwners(html) {
  const p = page(html);
  const owners = p.links.filter(l => { try { const u = new URL(l.href, INPI_ORIGIN); return u.pathname === INPI_CONTROLLER && u.searchParams.get('Action') === 'searchMarca' && u.searchParams.get('tipoPesquisa') === 'BY_CNPJ_NOME' && /^\d+$/.test(u.searchParams.get('pos') || ''); } catch { return false; } });
  if (owners.length) return { owners: owners.map(l => ({ name: l.text, url: officialUrl(l.href) })) };
  if (/nenhum|não foram encontrados|nao foram encontrados|encontrados\s+0\s+registros/i.test(p.summary) && /pesquisa/i.test(p.summary)) return { owners: [] };
  throw new Error('O INPI não confirmou o resultado por CNPJ; nova tentativa necessária.');
}
export function parseProcessList(html) {
  const p = page(html), records = [];
  for (const row of p.rows) {
    const cells = row.map(text), number = cells[0];
    if (!/^\d{9}$/.test(number)) continue;
    const a = descendants(row[0], 'a').find(n => /Action=detail/.test(attr(n, 'href')));
    if (!a || cells.length < 6) throw new Error('Linha de processo oficial incompleta.');
    const u = new URL(officialUrl(attr(a, 'href')));
    if (!/^\d+$/.test(u.searchParams.get('CodPedido') || '')) throw new Error('Identificador oficial inválido.');
    const [status, holder, classText] = cells.slice(-3), brand = cells[3];
    const nice = /NCL\(\d+\)\s*(\d{1,2})/.exec(classText);
    records.push({ number, url: u.href, brand, holders: holder, status, filingDate: date(cells[1]), classes: nice ? [nice[1]] : [], legacyClasses: nice ? [] : [classText].filter(Boolean) });
  }
  const totals = /Foram encontrados\s+(\d+)\s+processos/i.exec(p.summary);
  const pages = /Mostrando p[áa]gina\s+(\d+)\s+de\s+(\d+)/i.exec(p.summary);
  if (!totals || !pages || !records.length) throw new Error('O INPI não confirmou a lista de processos.');
  const current = Number(pages[1]), totalPages = Number(pages[2]), total = Number(totals[1]);
  const next = p.links.find(l => { try { const u = new URL(l.href, INPI_ORIGIN); return u.pathname === INPI_CONTROLLER && u.searchParams.get('Action') === 'nextPageMarca' && Number(u.searchParams.get('page')) === current + 1; } catch { return false; } });
  if (current < totalPages && !next) throw new Error('Paginação oficial incompleta.');
  return { records, total, current, totalPages, next: next ? officialUrl(next.href) : '' };
}
export function parseOfficialProfile(html, input, now = Date.now()) {
  const p = page(html), rows = p.rows.map(row => row.map(text));
  const field = label => rows.find(row => row.length>=2 && normalize(row[0]).replace(/\d/g, '') === normalize(label))?.[1] || '';
  const number = field('Nº do Processo'), brand = field('Marca'), status = field('Situação'), presentation=field('Apresentação');
  const holders = rows.filter(row => /^Titular\(\d+\):?$/.test(row[0])).map(row => row[1]).filter(Boolean);
  if (number !== input.number || (!brand && !/figurativa/i.test(presentation) && input.brand!=='-') || !status || !holders.length) throw new Error('Ficha oficial não confirmou número, marca e titular.');
  const datesHeader = rows.findIndex(row => /Data de Dep[óo]sito/.test(row[0]) && /Data de Concess[ãa]o/.test(row[1] || ''));
  const dates = datesHeader < 0 ? [] : rows.slice(datesHeader + 1).find(row => row.length === 3 && row.some(s => /^\d{2}\/\d{2}\/\d{4}$/.test(s)) && row.every(s => !s || s === '-' || /^\d{2}\/\d{2}\/\d{4}$/.test(s))) || [];
  const nationalHeader = rows.findIndex(row => normalize(row[0])==='classenacional' && normalize(row[1])==='subclassenacional');
  const national = nationalHeader < 0 ? [] : rows[nationalHeader+1] || [];
  const nationalText = /^\d{1,2}$/.test(national[0]) && /^\d{1,2}$/.test(national[1]) ? national[2] : '';
  const classRows = rows.filter(row => /NCL\(\d+\)\s*\d{1,2}/.test(row[0]) && row.length === 3);
  const specification=p.rows.filter(row=>row.length===3&&/NCL\(\d+\)\s*\d{1,2}/.test(text(row[0]))).map(row=>{
    const popup=descendants(row[2],'div').find(d=>/^especificacao\d+$/.test(attr(d,'id')));
    return popup ? text(descendants(popup,'td').find(td=>attr(td,'align')==='left')||row[2]) : text(row[2]);
  }).join('; ');
  const classes = [...new Set(classRows.map(row => /NCL\(\d+\)\s*(\d{1,2})/.exec(row[0])[1]))];
  const history = rows.filter(row => /^\d{4}$/.test(row[0]) && /^\d{2}\/\d{2}\/\d{4}$/.test(row[1]) && row.length >= 5).map(row => ({ rpi: row[0], publication_date: date(row[1]), dispatch_code: /^\d+$/.test(row[2]) ? row[2] : '', dispatch_name: row[2], complementary_text: row.at(-1).slice(0,12000), sourceUrl: `https://revistas.inpi.gov.br/pdf/Marcas${row[0]}.pdf` })).sort((a,b)=>b.publication_date.localeCompare(a.publication_date)||Number(b.rpi)-Number(a.rpi));
  return { number, brand, status, holders: holders.join('; '), holderNames: holders, presentation, attorney: field('Procurador'),
    classes: classes.length ? classes : input.classes || [], legacyClasses: input.legacyClasses || [], specification: specification || nationalText || '', disclaimer: field('Apostila'),
    filingDate: date(dates[0]) || input.filingDate || '', registrationDate: date(dates[1]), expiryDate: date(dates[2]), history,
    historyNote: history.length ? '' : 'A ficha consultada não trouxe publicações; confira a RPI e o cadastro oficial.',
    source: { name: 'INPI - pePI', url: officialUrl(input.url), kind: 'official-register', checkedAt: new Date(now).toISOString(), officialConfirmed: true } };
}
