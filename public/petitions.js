/**
 * MarcaFlow - Módulo de Petições Template
 * Biblioteca de petições padronizadas com preenchimento automático
 */

import { data, client } from "./store.js?v=2026.12.01";
import { escapeHtml } from "./utils.js?v=2026.12.01";

const LONG_FIELDS = new Set([
  "fundamentos",
  "provas_uso",
  "reputacao",
  "fundamentos_indeferimento",
  "fundamentos_distintividade",
  "fundamentos_similaridade",
  "fundamentos_resposta",
  "documentos",
  "motivo",
  "forma_pagamento",
  "escopo"
]);

const REQUIRED_FIELDS = new Set([
  "processo",
  "processo_oposicao",
  "marca",
  "classes",
  "opositor",
  "oposto",
  "titular",
  "cedente",
  "cessionario",
  "licenciante",
  "licenciado",
  "fundamentos",
  "indeferimento",
  "exigencia",
  "motivo",
  "valor",
  "terreno",
  "prazo"
]);

const FIELD_LABELS = {
  opositor: "Nome do Oposente",
  oposto: "Nome do Oposto / Depositante",
  titular: "Nome do Titular / Depositante",
  processo_oposicao: "Número do Processo de Oposição",
  processo: "Número do Processo",
  registro: "Número do Registro (se concedido)",
  marca: "Marca em questão",
  classes: "Classes de Nice",
  rpi: "Número da RPI",
  data_publicacao: "Data da publicação na RPI",
  rg: "RG do signatário/parte",
  cpf: "CPF/CNPJ",
  endereco: "Endereço completo",
  marca_oposente: "Marca do oposente",
  registro_oposente: "Registro/processo do oposente",
  classes_oposente: "Classes do oposente",
  fundamentos: "Fundamentos da manifestação",
  provas_uso: "Provas de uso",
  reputacao: "Elementos de reputação/distintividade",
  indeferimento: "Resumo do despacho de indeferimento",
  codigo_despacho: "Código do despacho",
  fundamentos_indeferimento: "Razões invocadas pelo INPI",
  fundamentos_distintividade: "Distintividade da marca",
  fundamentos_similaridade: "Ausência de colidência/similaridade",
  exigencia: "Descrição da exigência",
  data_exigencia: "Data da publicação da exigência",
  codigo_exigencia: "Código da exigência",
  fundamentos_resposta: "Manifestação técnica / resposta",
  documentos: "Documentos comprobatórios",
  motivo: "Motivo da desistência",
  cedente: "Nome do Cedente",
  rg_cedente: "RG do Cedente",
  cpf_cedente: "CPF/CNPJ do Cedente",
  endereco_cedente: "Endereço do Cedente",
  cessionario: "Nome do Cessionário",
  rg_cessionario: "RG do Cessionário",
  cpf_cessionario: "CPF/CNPJ do Cessionário",
  endereco_cessionario: "Endereço do Cessionário",
  valor: "Valor (R$)",
  forma_pagamento: "Forma e condições de pagamento",
  licenciante: "Nome do Licenciante",
  rg_licenciante: "RG do Licenciante",
  cpf_licenciante: "CPF/CNPJ do Licenciante",
  endereco_licenciante: "Endereço do Licenciante",
  licenciado: "Nome do Licenciado",
  rg_licenciado: "RG do Licenciado",
  cpf_licenciado: "CPF/CNPJ do Licenciado",
  endereco_licenciado: "Endereço do Licenciado",
  terreno: "Território de vigência",
  prazo: "Prazo do licenciamento",
  escopo: "Escopo e condições de uso da marca",
  cidade: "Cidade",
  data: "Data do documento",
  advogado: "Nome do procurador/advogado",
  estado: "UF da OAB",
  oab: "Número da OAB",
  testemunha1: "Testemunha 1 (nome e CPF)",
  testemunha2: "Testemunha 2 (nome e CPF)"
};

const PETITION_TYPES = {
  manifestacao_oposicao: {
    name: "Manifestação à Oposição",
    category: "Oposição",
    description: "Resposta à oposição de terceiros contra registro de marca",
    fields: [
      "titular", "rg", "cpf", "endereco",
      "processo", "processo_oposicao", "marca", "classes", "rpi", "data_publicacao",
      "opositor", "marca_oposente", "registro_oposente", "classes_oposente",
      "fundamentos", "provas_uso", "reputacao",
      "cidade", "data", "advogado", "estado", "oab"
    ]
  },
  recurso_indeferimento: {
    name: "Recurso contra Indeferimento",
    category: "Recurso",
    description: "Recurso administrativo contra decisão de indeferimento do INPI",
    fields: [
      "titular", "rg", "cpf", "endereco",
      "marca", "processo", "classes", "codigo_despacho", "rpi", "data_publicacao",
      "indeferimento", "fundamentos_indeferimento", "fundamentos_distintividade", "fundamentos_similaridade", "provas_uso",
      "cidade", "data", "advogado", "estado", "oab"
    ]
  },
  resposta_exigencia: {
    name: "Resposta a Exigência",
    category: "Exigência",
    description: "Manifestação técnica respondendo exigência do INPI",
    fields: [
      "titular", "rg", "cpf", "endereco",
      "marca", "processo", "classes", "data_exigencia", "codigo_exigencia",
      "exigencia", "fundamentos_resposta", "documentos",
      "cidade", "data", "advogado", "estado", "oab"
    ]
  },
  renunciacao_oposicao: {
    name: "Desistência de Oposição",
    category: "Oposição",
    description: "Manifestação de desistência da oposição formulada",
    fields: [
      "opositor", "rg", "cpf", "endereco",
      "oposto", "processo_oposicao", "marca", "classes", "rpi", "data_publicacao",
      "motivo", "cidade", "data", "advogado", "estado", "oab"
    ]
  },
  cessao: {
    name: "Cessão de Direitos",
    category: "Transferência",
    description: "Instrumento de cessão de direitos de marca",
    fields: [
      "cedente", "rg_cedente", "cpf_cedente", "endereco_cedente",
      "cessionario", "rg_cessionario", "cpf_cessionario", "endereco_cessionario",
      "marca", "processo", "registro", "classes", "valor", "forma_pagamento",
      "cidade", "data", "testemunha1", "testemunha2"
    ]
  },
  licenciamento: {
    name: "Contrato de Licenciamento",
    category: "Transferência",
    description: "Contrato de licença de uso de marca",
    fields: [
      "licenciante", "rg_licenciante", "cpf_licenciante", "endereco_licenciante",
      "licenciado", "rg_licenciado", "cpf_licenciado", "endereco_licenciado",
      "marca", "processo", "registro", "classes", "terreno", "prazo", "valor", "forma_pagamento", "escopo",
      "cidade", "data", "testemunha1", "testemunha2"
    ]
  }
};

function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function defaultPlaceholderValue(key) {
  if (key === "data") return new Date().toLocaleDateString("pt-BR");
  return "[a preencher]";
}

/**
 * Gera texto da petição com base no template e dados preenchidos
 */
function generatePetition(type, formData = {}) {
  const template = PETITIONS_TEMPLATES[type];
  const definition = PETITION_TYPES[type];
  if (!template || !definition) return "Tipo de petição inválido.";

  let text = `${template.header}${template.footer || ""}`;
  const merged = { ...formData };
  for (const field of definition.fields) {
    if (!String(merged[field] || "").trim()) {
      merged[field] = defaultPlaceholderValue(field);
    }
  }

  for (const [key, value] of Object.entries(merged)) {
    const placeholder = `{{${key}}}`;
    text = text.replace(new RegExp(escapeRegExp(placeholder), "g"), String(value || ""));
  }

  return text;
}

const PETITIONS_TEMPLATES = {
  manifestacao_oposicao: {
    header: `EXCELENTÍSSIMO SENHOR DOUTOR DIRETOR-GERAL DO INSTITUTO NACIONAL DA PROPRIEDADE INDUSTRIAL

À Diretoria de Marcas, Desenhos Industriais e Indicações Geográficas

**MANIFESTAÇÃO À OPOSIÇÃO**

Processo nº: {{processo}}
Protocolo da Oposição: {{processo_oposicao}}
Marca: {{marca}}
Classes: {{classes}}

{{titular}}, inscrito(a) no CPF/CNPJ sob o nº {{cpf}}, RG/identificação {{rg}}, com endereço em {{endereco}}, vem, respeitosamente, à presença de Vossa Senhoria, apresentar MANIFESTAÇÃO À OPOSIÇÃO formulada contra o pedido de registro da marca {{marca}}, pelas razões a seguir expostas:

**DOS FATOS**

O pedido de registro da marca {{marca}}, processo nº {{processo}} (Classes {{classes}}), foi publicado para oposição na RPI nº {{rpi}}, em {{data_publicacao}}.

O(A) oposente {{opositor}} alega colidência com a marca {{marca_oposente}}, registro/processo nº {{registro_oposente}}, Classe(s) {{classes_oposente}}.

**DOS FUNDAMENTOS**

1. **Distintividade e ausência de confusão:**
{{fundamentos}}

2. **Provas de uso:**
{{provas_uso}}

3. **Reputação e contexto de mercado:**
{{reputacao}}

**DOS PEDIDOS**

Diante do exposto, requer:

a) O recebimento e regular processamento da presente manifestação;
b) A improcedência integral da oposição formulada;
c) O deferimento do pedido de registro da marca {{marca}}.

Nestes termos,
Pede deferimento.

{{cidade}}, {{data}}.

___________________________
{{advogado}}
OAB/{{estado}} nº {{oab}}`,
    footer: `\n\n**DOCUMENTOS ANEXOS:**\n- Procuração (se aplicável)\n- Comprovante de pagamento da GRU\n- Provas de uso e material gráfico da marca`
  },

  recurso_indeferimento: {
    header: `EXCELENTÍSSIMO SENHOR DOUTOR DIRETOR-GERAL DO INSTITUTO NACIONAL DA PROPRIEDADE INDUSTRIAL

À Coordenação-Geral de Recursos e Processos Administrativos de Nulidade

**RECURSO CONTRA INDEFERIMENTO**

Processo nº: {{processo}}
Marca: {{marca}}
Classes: {{classes}}

{{titular}}, inscrito(a) no CPF/CNPJ sob o nº {{cpf}}, RG/identificação {{rg}}, com endereço em {{endereco}}, vem, respeitosamente, interpor **RECURSO ADMINISTRATIVO CONTRA INDEFERIMENTO** do pedido de registro da marca {{marca}}, pelas razões a seguir expostas:

**DO INDEFERIMENTO**

O pedido de registro da marca {{marca}} foi indeferido mediante despacho código {{codigo_despacho}}, publicado na RPI nº {{rpi}}, em {{data_publicacao}}.

Síntese do despacho: {{indeferimento}}
Razões invocadas pelo INPI: {{fundamentos_indeferimento}}

**DOS FUNDAMENTOS DO RECURSO**

1. **Distintividade da marca:**
{{fundamentos_distintividade}}

2. **Ausência de colidência ou similaridade:**
{{fundamentos_similaridade}}

3. **Provas de uso e consolidação:**
{{provas_uso}}

4. **Fundamentação legal:**
A marca {{marca}} atende aos requisitos de registrabilidade previstos na Lei da Propriedade Industrial (Lei nº 9.279/1996, arts. 122 e 124), não sendo suscetível de causar confusão ou associação indevida ao consumidor.

**DOS PEDIDOS**

Diante do exposto, requer:

a) O conhecimento e integral provimento do presente recurso;
b) A reforma da decisão de indeferimento;
c) O consequente deferimento do pedido de registro da marca {{marca}}.

Nestes termos,
Pede deferimento.

{{cidade}}, {{data}}.

___________________________
{{advogado}}
OAB/{{estado}} nº {{oab}}`,
    footer: `\n\n**DOCUMENTOS ANEXOS:**\n- Procuração (se aplicável)\n- Comprovante de pagamento da GRU do recurso\n- Provas de uso e documentos suplementares`
  },

  resposta_exigencia: {
    header: `EXCELENTÍSSIMO SENHOR DOUTOR DIRETOR-GERAL DO INSTITUTO NACIONAL DA PROPRIEDADE INDUSTRIAL

À Diretoria de Marcas, Desenhos Industriais e Indicações Geográficas

**RESPOSTA À EXIGÊNCIA**

Processo nº: {{processo}}
Marca: {{marca}}
Classes: {{classes}}
Exigência: {{exigencia}}

{{titular}}, inscrito(a) no CPF/CNPJ sob o nº {{cpf}}, RG/identificação {{rg}}, com endereço em {{endereco}}, vem, respeitosamente, apresentar **CUMPRIMENTO / RESPOSTA À EXIGÊNCIA** formulada no processo em epígrafe, nos termos a seguir:

**DA EXIGÊNCIA**

A exigência foi publicada em {{data_exigencia}}, mediante despacho código {{codigo_exigencia}}, nos seguintes termos: {{exigencia}}

**DA MANIFESTAÇÃO**

{{fundamentos_resposta}}

**DOS DOCUMENTOS COMPROBATÓRIOS**
{{documentos}}

**DOS PEDIDOS**

Diante do exposto, requer:

a) O recebimento da presente manifestação e documentos anexos;
b) O acolhimento do cumprimento da exigência;
c) O regular prosseguimento do exame do processo nº {{processo}}.

Nestes termos,
Pede deferimento.

{{cidade}}, {{data}}.

___________________________
{{advogado}}
OAB/{{estado}} nº {{oab}}`,
    footer: `\n\n**DOCUMENTOS ANEXOS:**\n- Procuração (se aplicável)\n- Comprovante de pagamento da GRU (quando aplicável)\n- Documentos solicitados na exigência`
  },

  renunciacao_oposicao: {
    header: `EXCELENTÍSSIMO SENHOR DOUTOR DIRETOR-GERAL DO INSTITUTO NACIONAL DA PROPRIEDADE INDUSTRIAL

À Diretoria de Marcas, Desenhos Industriais e Indicações Geográficas

**DESISTÊNCIA DE OPOSIÇÃO**

Processo oposto nº: {{processo_oposicao}}
Marca oposta: {{marca}}
Classes: {{classes}}
Requerido / Oposto: {{oposto}}

{{opositor}}, inscrito(a) no CPF/CNPJ sob o nº {{cpf}}, RG/identificação {{rg}}, com endereço em {{endereco}}, vem, respeitosamente, à presença de Vossa Senhoria, requerer a **DESISTÊNCIA DA OPOSIÇÃO** formulada contra o pedido de registro da marca {{marca}}, publicada na RPI nº {{rpi}} em {{data_publicacao}}.

**DOS FATOS E MOTIVAÇÃO**

{{motivo}}

**DO PEDIDO**

Diante do exposto, requer a homologação da presente desistência da oposição, para que o processo nº {{processo_oposicao}} prossiga seus trâmites regulares perante este Instituto.

Nestes termos,
Pede deferimento.

{{cidade}}, {{data}}.

___________________________
{{advogado}}
OAB/{{estado}} nº {{oab}}`,
    footer: `\n\n**DOCUMENTOS ANEXOS:**\n- Procuração com poderes específicos (se aplicável)\n- Comprovante de pagamento da GRU (se aplicável)`
  },

  cessao: {
    header: `**INSTRUMENTO PARTICULAR DE CESSÃO DE DIREITOS DE MARCA**

**CEDENTE:** {{cedente}}, inscrito(a) no CPF/CNPJ sob o nº {{cpf_cedente}}, RG/identificação {{rg_cedente}}, com endereço em {{endereco_cedente}}.

**CESSIONÁRIO:** {{cessionario}}, inscrito(a) no CPF/CNPJ sob o nº {{cpf_cessionario}}, RG/identificação {{rg_cessionario}}, com endereço em {{endereco_cessionario}}.

**OBJETO:** Cessão e transferência dos direitos relativos à marca {{marca}}, processo nº {{processo}}, registro nº {{registro}}, Classes {{classes}}.

**CLÁUSULA PRIMEIRA - DO OBJETO**

O(A) CEDENTE é legítimo(a) titular/requerente dos direitos relativos à marca {{marca}}, processo nº {{processo}}, registro nº {{registro}}, junto ao INPI, nas Classes {{classes}}.

**CLÁUSULA SEGUNDA - DA CESSÃO**

O(A) CEDENTE cede e transfere, em caráter irrevogável e irretratável, ao(à) CESSIONÁRIO(A), a integralidade dos direitos relativos à marca objeto deste instrumento, incluindo o direito de uso exclusivo e de defesa administrativa ou judicial após averbação perante o INPI.

**CLÁUSULA TERCEIRA - DO VALOR E PAGAMENTO**

A presente cessão é pactuada pelo valor de R$ {{valor}}, a ser pago pelo(a) CESSIONÁRIO(A) ao(à) CEDENTE da seguinte forma: {{forma_pagamento}}.

**CLÁUSULA QUARTA - DAS DECLARAÇÕES**

O(A) CEDENTE declara ser legítimo(a) titular da marca cedida e que os direitos objeto deste instrumento encontram-se livres de ônus ou gravames não informados às partes.

**CLÁUSULA QUINTA - DA AVERBAÇÃO NO INPI**

As partes comprometem-se a requerer a transferência de titularidade junto ao INPI, mediante recolhimento da GRU específica e apresentação deste instrumento.

**CLÁUSULA SEXTA - DO FORO**

Fica eleito o foro da comarca de {{cidade}} para dirimir quaisquer dúvidas oriundas deste contrato.

{{cidade}}, {{data}}.

___________________________
CEDENTE: {{cedente}}

___________________________
CESSIONÁRIO: {{cessionario}}

Testemunhas:

1. ___________________________
{{testemunha1}}

2. ___________________________
{{testemunha2}}`,
    footer: `\n\n**PROVIDÊNCIAS NO INPI:**\n- Emitir e pagar GRU de transferência de titularidade\n- Anexar instrumento assinado e documentos de representação`
  },

  licenciamento: {
    header: `**CONTRATO PARTICULAR DE LICENCIAMENTO DE USO DE MARCA**

**LICENCIANTE:** {{licenciante}}, inscrito(a) no CPF/CNPJ sob o nº {{cpf_licenciante}}, RG/identificação {{rg_licenciante}}, com endereço em {{endereco_licenciante}}.

**LICENCIADO:** {{licenciado}}, inscrito(a) no CPF/CNPJ sob o nº {{cpf_licenciado}}, RG/identificação {{rg_licenciado}}, com endereço em {{endereco_licenciado}}.

**OBJETO:** Licença de uso da marca {{marca}}, processo nº {{processo}}, registro nº {{registro}}, Classes {{classes}}.

**CLÁUSULA PRIMEIRA - DO OBJETO**

O(A) LICENCIANTE autoriza o(a) LICENCIADO(A) a utilizar a marca {{marca}}, processo nº {{processo}}, registro nº {{registro}}, Classes {{classes}}, observadas as especificações aprovadas e o disposto nos arts. 139 a 141 da Lei nº 9.279/1996.

**CLÁUSULA SEGUNDA - DO TERRITÓRIO E PRAZO**

A presente licença vigerá no território de {{terreno}}, pelo prazo de {{prazo}}, contado da assinatura deste instrumento.

**CLÁUSULA TERCEIRA - ESCOPO E CONTROLE DE QUALIDADE**

{{escopo}}

O(A) LICENCIANTE exercerá controle efetivo sobre as especificações, natureza e qualidade dos produtos ou serviços identificados com a marca licenciada.

**CLÁUSULA QUARTA - DA REMUNERAÇÃO**

Pela presente licença, o(a) LICENCIADO(A) pagará ao(à) LICENCIANTE o valor de R$ {{valor}}, na seguinte forma: {{forma_pagamento}}.

**CLÁUSULA QUINTA - DA AVERBAÇÃO NO INPI**

Para produção de efeitos perante terceiros, este contrato deverá ser submetido à averbação no INPI, conforme art. 140 da LPI.

**CLÁUSULA SEXTA - DO FORO**

Fica eleito o foro de {{cidade}} para dirimir eventuais controvérsias decorrentes deste instrumento.

{{cidade}}, {{data}}.

___________________________
LICENCIANTE: {{licenciante}}

___________________________
LICENCIADO: {{licenciado}}

Testemunhas:

1. ___________________________
{{testemunha1}}

2. ___________________________
{{testemunha2}}`,
    footer: `\n\n**PROVIDÊNCIAS NO INPI:**\n- Averbação do contrato de licença de uso (DIRPA/DICIG quando aplicável)\n- Recolhimento da GRU correspondente`
  }
};

function prefillFromProcess(form, processId) {
  const process = data.processes.find(p => p.id === processId);
  if (!process) return;
  const owner = client(process.clientId);
  const mapping = {
    marca: process.brand || "",
    processo: process.number || "",
    processo_oposicao: process.number || "",
    registro: process.status === "Registrado" ? (process.number || "") : "",
    classes: process.classes || "",
    titular: owner.name || "",
    cedente: owner.name || "",
    licenciante: owner.name || "",
    cpf: owner.document || "",
    cpf_cedente: owner.document || "",
    cpf_licenciante: owner.document || "",
    rpi: process.lastRpi || "",
    data_publicacao: process.lastPublicationDate || "",
    codigo_despacho: process.lastDispatchCode || "",
    codigo_exigencia: process.lastDispatchCode || "",
    data_exigencia: process.lastPublicationDate || ""
  };
  for (const [key, value] of Object.entries(mapping)) {
    if (form.elements[key] && value) {
      form.elements[key].value = value;
    }
  }
}

/**
 * Renderiza formulário de petição
 */
function renderPetitionForm(type) {
  const template = PETITION_TYPES[type];
  if (!template) return '<div class="empty">Tipo de petição inválido.</div>';

  const processOptions = data.processes.length
    ? `<label><span>Pré-preencher com processo da carteira (opcional)</span><select id="petition-process-select-${escapeHtml(type)}" data-petition-process="${escapeHtml(type)}"><option value="">Preencher manualmente</option>${data.processes.map(p => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.brand)} — ${escapeHtml(p.number || "Pré-depósito")} (Classe ${escapeHtml(p.classes || "N/A")})</option>`).join("")}</select></label>`
    : "";

  const fields = template.fields.map(field => {
    const label = FIELD_LABELS[field] || field;
    const isRequired = REQUIRED_FIELDS.has(field) ? "required " : "";
    const defaultValue = field === "data" ? ` value="${escapeHtml(new Date().toLocaleDateString("pt-BR"))}"` : "";
    if (LONG_FIELDS.has(field)) {
      return `<label><span>${escapeHtml(label)}</span><textarea ${isRequired}rows="3" name="${escapeHtml(field)}" placeholder="${escapeHtml(label)}"></textarea></label>`;
    }
    return `<label><span>${escapeHtml(label)}</span><input ${isRequired}name="${escapeHtml(field)}" placeholder="${escapeHtml(label)}"${defaultValue} /></label>`;
  }).join("");

  return `
    <form id="petition-form-${escapeHtml(type)}" class="agent-form">
      ${processOptions}
      <div class="form-grid">${fields}</div>
      <button class="primary-button" type="submit">Gerar Petição</button>
    </form>
  `;
}

/**
 * Handler para submit de petição
 */
function handlePetitionSubmit(event, type) {
  event.preventDefault();
  const formData = Object.fromEntries(new FormData(event.currentTarget));
  const petitionText = generatePetition(type, formData);

  const resultContainer = document.getElementById("petition-result");
  if (resultContainer) {
    resultContainer.innerHTML = `
      <div class="panel" style="margin-top: 15px;">
        <div class="panel-header"><div><h3>Petição Gerada</h3></div></div>
        <div class="panel-body">
          <textarea rows="20" style="width: 100%; font-family: monospace; font-size: 12px; padding: 10px; border: 1px solid var(--line); border-radius: 5px;" readonly>${escapeHtml(petitionText)}</textarea>
          <div class="page-actions" style="margin-top: 10px;">
            <button type="button" class="secondary-button" id="copy-petition-${escapeHtml(type)}">📋 Copiar</button>
            <button type="button" class="secondary-button" id="download-petition-${escapeHtml(type)}">📄 Baixar TXT</button>
          </div>
        </div>
      </div>
    `;

    const copyBtn = document.getElementById(`copy-petition-${type}`);
    const downloadBtn = document.getElementById(`download-petition-${type}`);

    copyBtn?.addEventListener("click", () => {
      navigator.clipboard?.writeText(petitionText).then(() => {
        alert("Petição copiada!");
      }).catch(() => {
        window.prompt("Copie a petição:", petitionText);
      });
    });

    downloadBtn?.addEventListener("click", () => {
      const blob = new Blob([petitionText], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `peticao_${type}_${Date.now()}.txt`;
      link.click();
      URL.revokeObjectURL(url);
    });
  }
}

/**
 * Renderiza view de petições
 */
function petitionsView() {
  const types = Object.entries(PETITION_TYPES).map(([key, value]) => `
    <article class="panel" style="margin-bottom: 15px;">
      <div class="panel-header"><div><h3>${escapeHtml(value.name)}</h3><span class="badge blue">${escapeHtml(value.category)}</span></div></div>
      <div class="panel-body">
        <p>${escapeHtml(value.description)}</p>
        <button type="button" class="primary-button" data-petition-type="${escapeHtml(key)}">Usar Template</button>
        <div id="petition-form-container-${escapeHtml(key)}" style="margin-top: 15px;"></div>
      </div>
    </article>
  `).join("");

  return `
    <div class="page-head"><div><h2>Petições Template</h2><p>Biblioteca de petições padronizadas para processos de marcas.</p></div></div>
    <div class="notice">Selecione um tipo de petição e preencha os campos (ou escolha um processo da carteira) para gerar a minuta para revisão e assinatura.</div>
    ${types}
    <div id="petition-result"></div>
  `;
}

/**
 * Exibe formulário de petição
 */
function showPetitionForm(type) {
  const container = document.getElementById(`petition-form-container-${type}`);
  if (container) {
    container.innerHTML = renderPetitionForm(type);
    const form = document.getElementById(`petition-form-${type}`);
    form?.querySelector(`[data-petition-process="${type}"]`)?.addEventListener("change", event => {
      prefillFromProcess(form, event.target.value);
    });
    form?.addEventListener("submit", event => handlePetitionSubmit(event, type));
  }
}

window.PETITION_TYPES = PETITION_TYPES;
window.generatePetition = generatePetition;
window.renderPetitionForm = renderPetitionForm;
window.handlePetitionSubmit = handlePetitionSubmit;
window.petitionsView = petitionsView;
window.showPetitionForm = showPetitionForm;

export {
  PETITION_TYPES,
  PETITIONS_TEMPLATES,
  generatePetition,
  renderPetitionForm,
  handlePetitionSubmit,
  petitionsView,
  showPetitionForm
};
