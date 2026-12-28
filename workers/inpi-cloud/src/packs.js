import { deflateSync, inflateSync } from 'node:zlib';

const MAX_BYTES = 768000;
const MAGIC = [77, 70, 90, 49]; // MFZ1: formato versionado, leitura JSON legada preservada.
export function encodePack(records) {
  const raw = new TextEncoder().encode(JSON.stringify(records));
  if (raw.length > MAX_BYTES) throw new RangeError('Bloco excede o limite seguro.');
  const compressed = deflateSync(raw, { level: 1 });
  const output = new Uint8Array(8 + compressed.length);
  output.set(MAGIC); new DataView(output.buffer).setUint32(4, raw.length, true); output.set(compressed, 8);
  return output.buffer;
}
export function decodePack(payload) {
  if (typeof payload === 'string') return JSON.parse(payload);
  const bytes = payload instanceof ArrayBuffer ? new Uint8Array(payload) : new Uint8Array(payload.buffer, payload.byteOffset, payload.byteLength);
  if (bytes.length < 9 || MAGIC.some((b, i) => bytes[i] !== b)) throw new Error('Formato do bloco desconhecido.');
  const size = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
  if (!size || size > MAX_BYTES) throw new RangeError('Bloco comprimido excede o limite seguro.');
  const raw = inflateSync(bytes.subarray(8), { maxOutputLength: size });
  if (raw.length !== size) throw new Error('Tamanho do bloco comprimido não confere.');
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
}
