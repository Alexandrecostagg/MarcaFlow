// Receita Federal: doze caracteres + dois DVs; compatível com CNPJ numérico.
export function normalizeCnpj(value) {
  const raw = String(value ?? '').trim().toUpperCase();
  if (/[^A-Z0-9./\s-]/.test(raw)) return '';
  const document = raw.replace(/[./\s-]/g, '');
  if (!/^[A-Z0-9]{12}\d{2}$/.test(document) || /^(.)\1{13}$/.test(document)) return '';
  const dv = text => {
    let sum = 0;
    for (let i = text.length - 1, weight = 2; i >= 0; i--, weight = weight === 9 ? 2 : weight + 1) sum += (text.charCodeAt(i) - 48) * weight;
    const remainder = sum % 11;
    return remainder < 2 ? '0' : String(11 - remainder);
  };
  const first = dv(document.slice(0, 12));
  return document.slice(12) === first + dv(document.slice(0, 12) + first) ? document : '';
}
export const formatCnpj = value => String(value || '').replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');

export const MAX_COMPANIES = 6;
export function comparisonDocuments(values) {
  if (!Array.isArray(values) || values.length < 2 || values.length > MAX_COMPANIES) return null;
  const docs = values.map(v => typeof v === 'string' ? normalizeCnpj(v) : '');
  return docs.every(Boolean) && new Set(docs).size === docs.length ? docs : null;
}
export const comparisonError = `Informe de 2 a ${MAX_COMPANIES} CNPJs válidos e distintos.`;
