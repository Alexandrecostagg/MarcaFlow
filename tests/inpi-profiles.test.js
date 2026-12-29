import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCnpj, formatCnpj } from '../public/cnpj.js';
import { parseProfile, sourceUrl, downloadProfile } from '../workers/inpi-cloud/src/profiles.js';
import { profileHtml, profileImport, profileOwner, profileDocument } from './fixtures/inpi-profile.js';
const input = { number: '900000001', owner: profileOwner, url: profileImport.processes[0].url };

test('CNPJ valida DVs numéricos e alfanuméricos sem aceitar CPF ou prefixo', () => {
  assert.equal(normalizeCnpj('11.222.333/0001-81'), '11222333000181');
  assert.equal(normalizeCnpj('12.abc.345/01de-35'), profileDocument);
  assert.equal(formatCnpj(profileDocument), '12.ABC.345/01DE-35');
  for (const value of ['11111111111', '12ABC34501DE34', '00000000000000', '11222333', '<11222333000181>']) assert.equal(normalizeCnpj(value), '');
});
test('página complementar confere número e titular e preserva datas e origem', () => {
  const p = parseProfile(profileHtml(), input);
  assert.equal(p.holders, profileOwner); assert.equal(p.expiryDate, '2027-08-05'); assert.equal(p.registrationDate, '1997-08-05');
  assert.equal(p.source.officialConfirmed, false); assert.equal(p.history.length, 0); assert.match(p.historyNote, /anterior/);
  const refused = parseProfile(profileHtml('900000001', { status: 'Indeferida ou arquivada', event: true }), input);
  assert.equal(refused.expiryDate, ''); assert.equal(refused.history[0].rpi, '2863'); assert.equal(refused.history[0].dispatch_code, 'IPAS024');
  assert.throws(() => parseProfile(profileHtml('900000002'), input));
  assert.throws(() => parseProfile(profileHtml('900000001', { owner: 'OUTRA EMPRESA' }), input));
  assert.throws(() => parseProfile(profileHtml('900000001', { expiry: '31/02/2027' }), input));
});
test('consulta complementar usa somente HTTPS autorizado, limita corpo e rejeita falha ou HTML divergente', async () => {
  for (const url of ['http://marcas.app/marcas/900000001/x-900000001/', 'https://marcas.app@evil.invalid/', 'https://marcas.app/marcas/900000002/x-900000002/', 'https://marcas.app:444/marcas/900000001/x-900000001/']) assert.throws(() => sourceUrl(url, input.number));
  await assert.rejects(downloadProfile(input, async () => new Response('error', { status: 503 })));
  await assert.rejects(downloadProfile(input, async () => new Response('x'.repeat(512001), { headers: { 'content-type': 'text/html' } })));
  await assert.rejects(downloadProfile(input, async () => new Response(null, { status: 302, headers: { location: 'https://untrusted.invalid/' } })));
  const parsed = await downloadProfile(input, async (url, options) => { assert.equal(url, input.url); assert.equal(options.redirect, 'manual'); return new Response(profileHtml(), { headers: { 'content-type': 'text/html' } }); });
  assert.equal(parsed.number, input.number);
});
