/**
 * MarcaFlow - Módulo de Busca Prévia Automatizada
 * Integração com API de busca do INPI (pePI)
 */

import { data, client } from "./store.js?v=2026.12.01";
import { recommendedClasses, availabilityRisk, parseClasses } from "./business.js?v=2026.12.01";
import { escapeHtml } from "./utils.js?v=2026.12.01";

const INPI_SEARCH_URL = "https://busca.inpi.gov.br/pePI/";
const INPI_API_BASE = "https://busca.inpi.gov.br/svc";

/**
 * Realiza busca de anterioridade na base do INPI
 * @param {string} brand - Nome da marca para buscar
 * @param {string[]} classes - Classes de Nice pretendidas
 * @returns {Promise<Array>} Lista de marcas encontradas
 */
async function searchINPI(brand = "", classes = [], number = "") {
  const token = await window.marcaFlowCloud?.getIdToken?.();
  if (!token) {
    throw new Error("Entre na sua conta para consultar o serviço próprio de índice INPI.");
  }
  const response = await fetch("/api/inpi-search", {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ brand, classes, number, limit: 30 })
  }).catch(() => null);
  if (!response) {
    throw new Error("Serviço próprio INPI indisponível. Use a comparação local ou o pePI oficial.");
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.fallback) {
    throw new Error(payload.error || "Consulta ao índice próprio INPI indisponível neste ambiente.");
  }
  return (payload.results || []).map((item, index) => ({
    id: item.number || `idx-${index}`,
    number: item.number || "",
    brand: item.brand || "",
    classes: parseClasses(item.classes),
    status: item.lastDispatchName || item.status || "Indexado",
    owner: item.holders || "",
    lastRpi: item.lastRpi || payload.lastRpi || ""
  }));
}

async function searchPortfolio(brand, classes = []) {
  return data.processes.map(process => ({ ...process, classes: parseClasses(process.classes), owner: client(process.clientId).name }))
    .filter(process => calculateSimilarity({ brand }, process) >= 0.4 && (!classes.length || process.classes.some(code => classes.includes(code))));
}

/**
 * Parse dos resultados da API do INPI
 * @param {Array} rawResults - Resultados brutos da API
 * @returns {Array} Resultados formatados
 */
function parseSearchResults(rawResults) {
  if (!rawResults || !Array.isArray(rawResults)) return [];

  return rawResults.map((item, index) => ({
    id: index,
    number: item.numero || item.processo || "",
    brand: item.marca || item.nome || "",
    classes: parseClasses(item.classe || item.classes || ""),
    status: item.status || item.situacao || "",
    owner: item.titular || item.proprietario || "",
    ownerDocument: item.cpfCnpj || item.documento || "",
    filingDate: item.dataDeposito || item.protocolo || "",
    presentation: item.apresentacao || "",
    specification: item.especificacao || "",
    similarity: calculateSimilarity(item, { brand: "" }) // Será calculado externamente
  }));
}

/**
 * Calcula similaridade entre duas marcas
 * @param {Object} target - Marca alvo
 * @param {Object} candidate - Marca candidata
 * @returns {number} Pontuação de similaridade (0-1)
 */
function calculateSimilarity(target, candidate) {
  const clean = (text) => String(text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

  const targetClean = clean(target.brand);
  const candidateClean = clean(candidate.brand);

  if (!targetClean || !candidateClean) return 0;

  // Similaridade exata
  if (targetClean === candidateClean) return 1.0;

  // Similaridade de inclusão
  if (targetClean.includes(candidateClean) || candidateClean.includes(targetClean)) {
    return 0.8;
  }

  // Distância de_edit (Levenshtein simplificado)
  const distance = levenshteinDistance(targetClean, candidateClean);
  const maxLength = Math.max(targetClean.length, candidateClean.length);
  const similarity = 1 - (distance / maxLength);

  return Math.round(similarity * 100) / 100;
}

/**
 * Calcula distância de Levenshtein entre duas strings
 * @param {string} str1 - Primeira string
 * @param {string} str2 - Segunda string
 * @returns {number} Distância
 */
function levenshteinDistance(str1, str2) {
  const matrix = [];

  for (let i = 0; i <= str2.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= str1.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= str2.length; i++) {
    for (let j = 1; j <= str1.length; j++) {
      if (str2.charAt(i - 1) === str1.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substituição
          matrix[i][j - 1] + 1,     // inserção
          matrix[i - 1][j] + 1      // deleção
        );
      }
    }
  }

  return matrix[str2.length][str1.length];
}

/**
 * Analisa resultados da busca e gera relatório de risco
 * @param {string} brand - Marca pretendida
 * @param {string[]} classes - Classes pretendidas
 * @param {Array} searchResults - Resultados da busca INPI
 * @returns {Object} Relatório de análise
 */
function analyzeResults(brand, classes, searchResults) {
  const target = { brand, classes };
  const candidates = searchResults.map(result => ({
    ...result,
    risk: availabilityRisk(target, result, window.AFFINITY_GROUPS || [])
  }));

  // Agrupa por risco
  const riskCounts = candidates.reduce((acc, item) => {
    acc[item.risk] = (acc[item.risk] || 0) + 1;
    return acc;
  }, {});

  // Ordena por risco (Alto > Médio > Baixo)
  const riskOrder = { Alto: 3, Médio: 2, Baixo: 1 };
  candidates.sort((a, b) => riskOrder[b.risk] - riskOrder[a.risk]);

  return {
    brand,
    classes,
    candidates,
    riskCounts,
    totalResults: candidates.length,
    highRisk: riskCounts.Alto || 0,
    mediumRisk: riskCounts.Médio || 0,
    lowRisk: riskCounts.Baixo || 0,
    recommendation: getRecommendation(riskCounts)
  };
}

/**
 * Gera recomendação baseada nos riscos encontrados
 * @param {Object} riskCounts - Contagem por risco
 * @returns {string} Recomendação
 */
function getRecommendation(riskCounts) {
  if (riskCounts.Alto > 0) {
    return "Risco alto detectado. Recomenda-se analisar alternativas de nome antes de proceder com o depósito.";
  }
  if (riskCounts.Médio > 0) {
    return "Risco moderado. Considere analisar as marcas semelhantes encontradas e avaliar estratégias de diferenciação.";
  }
  return "Não foram encontrados conflitos relevantes nesta carteira. Pesquise na base oficial antes de avaliar a disponibilidade.";
}

/**
 * Gera HTML do relatório de busca automatizada
 * @param {Object} analysis - Análise dos resultados
 * @returns {string} HTML do relatório
 */
function renderSearchReport(analysis, sourceLabel = "Comparação com a carteira", { partialIndex = false } = {}) {
  const tone = { Alto: "red", Médio: "amber", Baixo: "green" };
  const recommendation = partialIndex && !analysis.highRisk && !analysis.mediumRisk
    ? "Não foram encontrados conflitos nas edições indexadas. Complemente a pesquisa na base oficial do INPI."
    : analysis.recommendation;

  return `
    <div class="proposal-summary">
      <span class="badge violet">${escapeHtml(sourceLabel)}</span>
      <h3>${escapeHtml(analysis.brand)}</h3>
      <p class="subtle">Classes: ${escapeHtml(analysis.classes.join(", "))}</p>
      ${partialIndex ? '<p class="subtle">Esta consulta cobre somente as edições importadas da RPI, não todo o histórico de marcas do INPI.</p>' : ''}
      
      <div class="risk-summary" style="margin: 15px 0;">
        <span class="badge red">${analysis.highRisk} alto</span>
        <span class="badge amber">${analysis.mediumRisk} médio</span>
        <span class="badge green">${analysis.lowRisk} baixo</span>
        <span class="badge gray">${analysis.totalResults} total</span>
      </div>

      <div class="notice ${analysis.highRisk > 0 ? '' : 'quiet'}">
        <strong>Recomendação:</strong> ${escapeHtml(recommendation)}
      </div>

      <div class="candidate-list" style="margin-top: 15px;">
        ${analysis.candidates.map(item => `
          <div class="candidate-item">
            <div>
              <strong>${escapeHtml(item.brand)}</strong>
              <span>Classes ${escapeHtml(item.classes.join(", ") || "não informadas")} · ${escapeHtml(item.status || "status não informado")}</span>
              <small>Processo: ${escapeHtml(item.number || "N/A")} · Titular: ${escapeHtml(item.owner || "N/A")}</small>
            </div>
            <span class="badge ${tone[item.risk]}">${escapeHtml(item.risk)}</span>
          </div>
        `).join("")}
      </div>

      <div class="page-actions" style="margin-top: 15px;">
        <button type="button" class="secondary-button" data-go="availability">Triar disponibilidade</button>
        <button type="button" class="secondary-button" id="clear-portfolio-search">Limpar resultado</button>
        <a class="link-button" href="${INPI_SEARCH_URL}" target="_blank" rel="noreferrer">Abrir busca oficial ↗</a>
      </div>
    </div>
  `;
}

/**
 * Handler para formulário de busca automatizada
 */
function handleAutomatedSearch(event) {
  event.preventDefault();
  runPortfolioOrRemoteSearch(event.currentTarget, { remote: false });
}

function handleOwnInpiSearch() {
  const searchForm = document.getElementById("automated-search-form");
  if (!searchForm) return;
  runPortfolioOrRemoteSearch(searchForm, { remote: true });
}

function runPortfolioOrRemoteSearch(searchForm, { remote = false } = {}) {
  const formData = new FormData(searchForm);
  const brand = String(formData.get("brand") || "").trim();
  const classesText = formData.get("classes");
  const classes = parseClasses(classesText);

  if (!brand || !classes.length) {
    alert("Informe a marca e pelo menos uma classe.");
    return;
  }

  const resultContainer = document.getElementById("automated-search-result");
  if (resultContainer) {
    resultContainer.innerHTML = `<div class="empty">${remote ? "Consultando índice próprio INPI..." : "Comparando com a carteira deste usuário..."}</div>`;
  }

  const runner = remote ? searchINPI(brand, classes) : searchPortfolio(brand, classes);
  const sourceLabel = remote ? "Índice próprio INPI" : "Comparação com a carteira";

  runner
    .then(results => {
      const analysis = analyzeResults(brand, classes, results);
      if (resultContainer) {
        resultContainer.innerHTML = renderSearchReport(analysis, sourceLabel, { partialIndex: remote });
        resultContainer.querySelectorAll("[data-go]").forEach(button => {
          button.addEventListener("click", () => {
            window.view = button.dataset.go;
            window.render();
          });
        });
        resultContainer.querySelector("#clear-portfolio-search")?.addEventListener("click", () => {
          searchForm?.reset();
          resultContainer.innerHTML = '<div class="empty">Realize uma busca para ver os resultados.</div>';
          searchForm?.elements.brand?.focus();
        });
      }
    })
    .catch(error => {
      if (resultContainer) {
        resultContainer.innerHTML = `
          <div class="notice">
            <strong>Erro na busca:</strong> ${escapeHtml(error.message)}
            <p class="subtle">Tente a comparação na carteira ou utilize a busca oficial diretamente no pePI.</p>
          </div>
        `;
      }
    });
}

export {
  searchINPI,
  searchPortfolio,
  parseSearchResults,
  calculateSimilarity,
  levenshteinDistance,
  analyzeResults,
  renderSearchReport,
  handleAutomatedSearch,
  handleOwnInpiSearch,
  INPI_SEARCH_URL
};
