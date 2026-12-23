import test from 'node:test';
import assert from 'node:assert/strict';
import { selectFirebaseRuntime } from '../public/firebase-runtime.js';
test('homologação local seleciona projeto fictício sem credenciais de produção', () => {
  const runtime = selectFirebaseRuntime(new URL('http://127.0.0.1:3400/?emulator=1'));
  assert.equal(runtime.emulator, true); assert.equal(runtime.config.projectId, 'demo-marcaflow'); assert.equal(runtime.config.apiKey, 'fake-api-key');
});
test('produção não aceita flag de emulador nem host que imita localhost', () => {
  for (const host of ['https://marcaflow.pages.dev', 'https://localhost.example.invalid']) assert.throws(() => selectFirebaseRuntime(new URL(host+'/?emulator=1')), /somente/);
});
test('sem seleção explícita a configuração existente é preservada', () => {
  assert.equal(selectFirebaseRuntime(new URL('https://marcaflow.pages.dev/')).config.projectId, 'marcaflow-inpi');
});
