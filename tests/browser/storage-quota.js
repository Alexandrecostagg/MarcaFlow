// Diagnóstico servido somente com --emulators --storage-qa, fora dos assets publicados.
if (!['127.0.0.1', 'localhost'].includes(location.hostname) || new URL(location.href).searchParams.get('emulator') !== '1') throw new Error('Diagnóstico restrito à homologação local.');
let blocked = false;
const original = Storage.prototype.setItem;
Storage.prototype.setItem = function (key, value) {
  if (blocked && key.startsWith('marcaflow-v2:') && !key.includes(':backup:')) throw new DOMException('Quota simulada para homologação', 'QuotaExceededError');
  return original.call(this, key, value);
};
const panel = document.createElement('aside');
panel.style.cssText = 'position:fixed;bottom:8px;right:8px;z-index:1000;background:#fff4cc;color:#222;padding:12px;border:2px solid #896300;border-radius:8px';
panel.setAttribute('aria-label', 'Diagnóstico local de armazenamento');
panel.innerHTML = '<strong>Homologação: falha de armazenamento</strong><br><button type="button">Bloquear gravação (teste)</button><button type="button">Liberar gravação (teste)</button><p role="status">Gravação liberada</p><p role="alert"></p>';
const [block, release] = panel.querySelectorAll('button');
function setBlocked(value) { blocked = value; panel.querySelector('p').textContent = value ? 'Quota simulada: gravação bloqueada' : 'Gravação liberada'; }
block.addEventListener('click', () => setBlocked(true));
release.addEventListener('click', () => setBlocked(false));
// Exibe os alertas no próprio diagnóstico para manter a inspeção da página acessível.
window.alert = message => { panel.querySelector('[role="alert"]').textContent = message; };
document.body.append(panel);
