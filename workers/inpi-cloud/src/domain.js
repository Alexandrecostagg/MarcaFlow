export const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
export const digits = value => String(value ?? '').replace(/\D/g, '');
export const classes = value => Array.isArray(value) ? value.map(String).filter(Boolean) : String(value || '').split(',').map(s => s.trim()).filter(Boolean);
export const normalize = value => String(value || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');
export function phonetic(value) {
  return normalize(value).replace(/[^a-z]/g, '').replace(/ch/g, 'x').replace(/lh/g, 'li').replace(/nh/g, 'ni').replace(/ph/g, 'f').replace(/c([ei])/g, 's$1').replace(/g([ei])/g, 'j$1').replace(/[çxz]/g, 's').replace(/[kq]/g, 'k').replace(/w/g, 'v').replace(/y/g, 'i').replace(/h/g, '').replace(/([a-z])\1+/g, '$1');
}
function distance(a, b) {
  if (a === b) return 0;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 0; i < a.length; i++) {
    const current = [i + 1];
    for (let j = 0; j < b.length; j++) current.push(Math.min(previous[j + 1] + 1, current[j] + 1, previous[j] + (a[i] === b[j] ? 0 : 1)));
    previous = current;
  }
  return previous[b.length];
}
export function similarity(a, b) {
  a = normalize(a); b = normalize(b);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return Math.round(Math.max(.8, Math.min(a.length, b.length) / Math.max(a.length, b.length)) * 100) / 100;
  const pa = phonetic(a), pb = phonetic(b);
  if (pa && pa === pb) return .92;
  const normal = 1 - distance(a, b) / Math.max(a.length, b.length);
  const phon = pa && pb ? (1 - distance(pa, pb) / Math.max(pa.length, pb.length)) * .95 : 0;
  return Math.round(Math.max(normal, phon) * 100) / 100;
}
const affinities = [['25', '35'], ['9', '42'], ['29', '30', '32', '43'], ['3', '44'], ['36', '45'], ['39', '43']];
export function compatible(a, b) {
  a = classes(a); b = classes(b);
  return a.some(c => b.includes(c)) || affinities.some(g => a.some(c => g.includes(c)) && b.some(c => g.includes(c)));
}
export function collision(a, ac, b, bc) {
  const score = similarity(a, b), related = compatible(ac, bc);
  return { similarity: score, risk: score >= .8 && related ? 'Alto' : (score >= .65 && related) || score >= .85 ? 'Médio' : 'Baixo' };
}
export function tokens(record) {
  return [record.number, record.brand, record.brand_norm, record.phonetic, record.holders, record.classes, record.last_dispatch_name, record.complementary_text].join(' ').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}_]+/gu) || [];
}
export const indexTerms = records => [...new Set(records.flatMap(tokens))].join(' ');
export function searchRecord(record, query, requestedClasses) {
  return { number: record.number, brand: record.brand, presentation: record.presentation, classes: classes(record.classes), holders: record.holders, attorney: record.attorney, lastRpi: record.last_rpi, lastPublicationDate: record.last_publication_date, lastDispatchCode: record.last_dispatch_code, lastDispatchName: record.last_dispatch_name, complementaryText: record.complementary_text, filingDate: record.filing_date || '', registrationDate: record.registration_date || '', expiryDate: record.expiry_date || '', ...collision(query || record.brand, requestedClasses, record.brand, record.classes) };
}
export const rank = (a, b) => ({ Alto: 3, Médio: 2, Baixo: 1 }[b.risk] - { Alto: 3, Médio: 2, Baixo: 1 }[a.risk]) || b.similarity - a.similarity;
export function splitPack(records, prefix) {
  const payload = JSON.stringify(records);
  if (records.length <= 500 && new TextEncoder().encode(payload).length <= 512000) return [{ prefix, records }];
  if (prefix.length >= 20 || records.some(r => r.number.length <= prefix.length)) throw new Error('Bloco do índice excede o limite seguro.');
  const children = new Map();
  for (const r of records) { const key = r.number.slice(0, prefix.length + 1); if (!children.has(key)) children.set(key, []); children.get(key).push(r); }
  return [...children].flatMap(([key, rows]) => splitPack(rows, key));
}
export function dispatchRule(name) {
  const n = clean(name).toLowerCase();
  if (n.includes('publicação de pedido') && n.includes('oposição')) return { severity: 'atencao', status: 'Publicado na RPI', flowStage: 'Publicação', nextAction: 'Monitorar prazo de oposicao', legal: 60, internal: 55 };
  if (n.includes('oposição')) return { severity: 'critico', status: 'Com oposição', flowStage: 'Oposição', nextAction: 'Preparar manifestacao a oposicao', legal: 60, internal: 55 };
  if (n.includes('exigência formal')) return { severity: 'critico', status: 'Com exigência', flowStage: 'Exame', nextAction: 'Responder exigencia formal', legal: 5, internal: 4 };
  if (n.includes('exigência')) return { severity: 'atencao', status: 'Com exigência', flowStage: 'Exame', nextAction: 'Responder exigencia', legal: 60, internal: 55 };
  if (n.includes('indeferimento')) return { severity: 'critico', status: 'Indeferido', flowStage: 'Recurso', nextAction: 'Avaliar recurso contra indeferimento', legal: 60, internal: 55 };
  if (n.includes('concessão de registro')) return { severity: 'informativo', status: 'Registrado', flowStage: 'Registro', nextAction: 'Baixar e arquivar certificado' };
  if (n.includes('deferimento do pedido')) return { severity: 'informativo', status: 'Deferido', flowStage: 'Concessão', nextAction: 'Acompanhar concessao automatica' };
  return { severity: 'revisar', nextAction: 'Conferir despacho no PDF oficial' };
}
export function addDays(date, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Data da RPI inválida.');
  const d = new Date(`${date}T00:00:00Z`);
  if (d.toISOString().slice(0, 10) !== date) throw new Error('Data da RPI inválida.');
  d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10);
}
