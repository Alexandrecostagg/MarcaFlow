import { createHash } from 'node:crypto';
import { Unzip, UnzipInflate } from 'fflate';
import { SaxesParser } from 'saxes';
import { addDays, clean, digits } from './domain.js';

const PORTAL = 'https://revistas.inpi.gov.br/rpi/';
const MAX_ZIP = 64 * 1024 * 1024, MAX_XML = 256 * 1024 * 1024;
export function editionFromPortal(html) {
  const numbers = [...html.matchAll(/\bRM(\d+)\.zip\b/gi)].map(m => Number(m[1]));
  if (!numbers.length) throw new Error('Portal sem edição de Marcas.');
  return Math.max(...numbers);
}
export async function latestEdition(fetchImpl = fetch) {
  const response = await fetchImpl(PORTAL, { redirect: 'manual', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error('Portal INPI indisponível.');
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > 4 * 1024 * 1024) throw new Error('Portal acima do limite.');
  return editionFromPortal(new TextDecoder().decode(bytes));
}
export function rpiParser(expected) {
  const parser = new SaxesParser(), path = [], records = [];
  let edition, publicationDate, record, dispatch, field, attorneySeen = false, fallbackBrand = '', text = '';
  parser.on('doctype', () => { throw new Error('DTD não permitido no XML da RPI.'); });
  parser.on('opentag', tag => {
    path.push(tag.name);
    if (path.length === 1) {
      if (tag.name !== 'revista' || tag.attributes.numero !== String(expected)) throw new Error('Edição do XML não confere.');
      edition = tag.attributes.numero;
      const raw = tag.attributes.data || '', m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
      publicationDate = m ? `${m[3]}-${m[2]}-${m[1]}` : raw;
      addDays(publicationDate, 0);
    }
    if (tag.name === 'processo') {
      const processDate = name => {
        const raw = tag.attributes[name]; if (!raw) return '';
        const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
        const value = m ? `${m[3]}-${m[2]}-${m[1]}` : raw;
        addDays(value, 0); return value;
      };
      record = { number: digits(tag.attributes.numero), brand: '', presentation: '', classes: [], holders: [], attorney: '', dispatches: [], filingDate: processDate('data-deposito'), registrationDate: processDate('data-concessao'), expiryDate: processDate('data-vigencia') };
      attorneySeen = false; fallbackBrand = clean(tag.attributes.nome);
    }
    if (!record) return;
    if (tag.name === 'marca') { record.presentation = clean(tag.attributes.apresentacao); record.brand = clean(tag.attributes.nome); }
    if (tag.name === 'classe-nice' && tag.attributes.codigo && !record.classes.includes(tag.attributes.codigo)) record.classes.push(tag.attributes.codigo);
    if (tag.name === 'titular') { const name = clean(tag.attributes['nome-razao-social']); if (name && !record.holders.includes(name)) record.holders.push(name); }
    if (tag.name === 'despacho') dispatch = { code: clean(tag.attributes.codigo) || 'Sem codigo', name: clean(tag.attributes.nome) || 'Despacho sem nome', complementaryText: '' };
    const directAttorney = tag.name === 'procurador' && path.at(-2) === 'processo' && !attorneySeen;
    if (directAttorney) attorneySeen = true;
    if ((tag.name === 'nome' && path.at(-2) === 'marca') || directAttorney || tag.name === 'texto-complementar') { field = tag.name; text = ''; }
  });
  const append = value => { if (field) { text += value; if (text.length > 1000000) throw new Error('Campo XML acima do limite.'); } };
  parser.on('text', append); parser.on('cdata', append);
  parser.on('closetag', tag => {
    if (record && field === tag.name) {
      if (field === 'nome') record.brand = clean(text) || record.brand;
      if (field === 'procurador') record.attorney = clean(text);
      if (field === 'texto-complementar' && dispatch) dispatch.complementaryText = clean(text);
      field = null;
    }
    if (tag.name === 'despacho' && record && dispatch) { record.dispatches.push(dispatch); dispatch = null; }
    if (tag.name === 'processo' && record) {
      record.brand ||= fallbackBrand;
      if (!/^\d{1,20}$/.test(record.number)) throw new Error('Número do processo inválido no XML.');
      records.push(record); record = null;
      if (records.length > 100000) throw new Error('Edição acima do limite de processos por atualização gratuita.');
    }
    path.pop();
  });
  return { write(text) { parser.write(text); }, close() { parser.close(); if (!edition || !records.length) throw new Error('XML sem processos de Marcas.'); return { rpi: edition, publicationDate, records }; } };
}

export async function downloadEdition(number, fetchImpl = fetch) {
  if (!Number.isInteger(number) || number < 1) throw new Error('Edição inválida.');
  for (let attempt = 0; attempt < 2; attempt++) {
    try { return await downloadAttempt(number, fetchImpl); }
    catch (error) {
      if (!error.retryable || attempt === 1) throw error;
      // Repete somente transporte/HTTP 5xx, antes de qualquer escrita SQL.
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
  }
}
class SourceUnavailable extends Error {
  constructor(message, retryable) { super(message); this.retryable = retryable; }
}
async function downloadAttempt(number, fetchImpl) {
  let response;
  try { response = await fetchImpl(`https://revistas.inpi.gov.br/txt/RM${number}.zip`, { redirect: 'manual', signal: AbortSignal.timeout(60000) }); }
  catch { throw new SourceUnavailable('Conexão ao INPI interrompida antes do download.', true); }
  if (!response.ok || Number(response.headers.get('content-length')) > MAX_ZIP) {
    await response.body?.cancel().catch(() => {});
    if (!response.ok) throw new SourceUnavailable(`Download da RPI indisponível (HTTP ${response.status}).`, response.status >= 500 && response.status <= 599);
    throw new Error('ZIP da RPI acima do limite.');
  }
  const parser = rpiParser(number), digest = createHash('sha256');
  let zipBytes = 0, xmlBytes = 0, files = 0, complete = false, decoder, initial = new Uint8Array(), failed;
  const unzip = new Unzip(file => {
    if (!file.name.toLowerCase().endsWith('.xml')) return;
    files++;
    if (files !== 1 || file.originalSize > MAX_XML) throw new Error('ZIP deve conter um único XML dentro do limite.');
    file.ondata = (error, data, final) => {
      if (error) { failed = error; return; }
      xmlBytes += data.length;
      if (xmlBytes > MAX_XML) throw new Error('XML da RPI acima do limite.');
      digest.update(data);
      if (!decoder) {
        const buffer = new Uint8Array(initial.length + data.length); buffer.set(initial); buffer.set(data, initial.length); initial = buffer;
        if (initial.length < 256 && !final) return;
        const declaration = new TextDecoder('latin1').decode(initial.subarray(0, 256));
        const encoding = /encoding=["']([^"']+)["']/i.exec(declaration)?.[1] || 'utf-8';
        if (!/^(utf-8|utf8|iso-8859-1|windows-1252)$/i.test(encoding)) throw new Error('Codificação do XML não suportada.');
        decoder = new TextDecoder(encoding, { fatal: true }); data = initial; initial = new Uint8Array();
      }
      parser.write(decoder.decode(data, { stream: !final }));
      if (final) complete = true;
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  if (!response.body) throw new Error('Download sem conteúdo.');
  const reader = response.body.getReader();
  try {
    while (true) {
      let chunk;
      try { chunk = await reader.read(); }
      catch { throw new SourceUnavailable(`Conexão ao INPI interrompida após ${zipBytes} bytes.`, true); }
      const { done, value } = chunk; if (done) break;
      zipBytes += value.length; if (zipBytes > MAX_ZIP) throw new Error('ZIP acima do limite.');
      // Limita o pico de memória da descompressão e do parser SAX.
      for (let i = 0; i < value.length; i += 32768) unzip.push(value.subarray(i, i + 32768), false);
      if (failed) throw failed;
    }
    unzip.push(new Uint8Array(), true);
    if (failed || files !== 1 || !complete) throw new Error('ZIP/XML incompleto.');
    return { ...parser.close(), sha256: digest.digest('hex') };
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}
