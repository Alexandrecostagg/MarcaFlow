export const profileDocument = '12ABC34501DE35';
export const profileOwner = 'EMPRESA SINTETICA LTDA';
export function profileHtml(number = '900000001', { owner = profileOwner, expiry = '05/08/2027', status = 'Registrada', event = false } = {}) {
  const fact = (key, value) => `<div class="rotulo">${key}</div><div class="valor">${value}</div>`;
  return `<html><h1 class="titulo-processo">MARCA SINTETICA</h1>${fact('Nº do processo', `<code>${number}</code>`)}${fact('Situação', `<span>${status}</span>`)}${fact('Depósito', '06/04/1995')}${status === 'Registrada' ? fact('Concessão', '05/08/1997') + fact('Vigência até', expiry) : ''}
    <dl class="ficha"><dt>Titular</dt><dd><a>${owner}</a> (MT)</dd><dt>Apresentação</dt><dd>Nominativa</dd><dt>Procurador</dt><dd>Representante sintético</dd></dl>
    <a class="ncl">NCL 35</a><p class="espec">Comércio de alimentos</p>
    ${event ? '<ol class="timeline"><li><div class="quando"><b>18/11/2025</b> · RPI 2863</div><div class="evento">Indeferimento do pedido <a class="cod" href="/despachos/ipas024/">IPAS024</a></div><p class="complemento">Fundamento sintético</p></li></ol>' : ''}</html>`;
}
export const profileImport = {
  document: profileDocument, owner: profileOwner,
  evidence: [{ url: 'https://revistas.inpi.gov.br/pdf/Marcas2000.pdf', note: 'Vínculo sintético para ensaio' }],
  processes: ['900000001', '900000002', '900000003'].map(number => ({ number, url: `https://marcas.app/marcas/${number}/marca-sintetica-${number}/` }))
};
