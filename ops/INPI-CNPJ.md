# Consulta por CNPJ

## Descoberta geral e comparação

A busca aceita qualquer CNPJ válido, sem cadastrar previamente empresa ou
processos. O POST autenticado ao Pages cria ou reaproveita uma consulta
persistente no mesmo Durable Object. O alarme existente percorre o fluxo
anônimo público do pePI: pesquisa por CNPJ exato, denominações encontradas,
paginação e fichas individuais. Nenhum login do INPI, CAPTCHA ou bloqueio é
contornado; indisponibilidade fica explícita e é repetida com backoff. Uma
sessão anônima separada por consulta permanece privada no Worker e é descartada
ao concluir. A página pode ser fechada sem interromper a descoberta.

O cache é atualizado após 24 horas por consulta, sujeito à prioridade da carga
RPI e às franquias. São admitidas até 20 novas consultas/renovações diárias e
500 etapas de consulta por dia (cada etapa segue no máximo três
redirecionamentos internos permitidos). Um limite conservador de 1.000 CNPJs
acompanhados e a margem de 750 MB impedem crescimento descontrolado. Esses
limites não são ampliados automaticamente. Pausas por orçamento retomam após
a renovação UTC; falha de fonte nunca equivale a zero processos.

O índice `owner_process_links(document,number)` permite múltiplos titulares por
processo. Nomes antigos retornados pelo mesmo CNPJ são percorridos e resultados
duplicados não geram novas leituras de ficha. Uma consulta só é marcada como
concluída depois de materializar as páginas e o total informado pelo INPI.
Uma busca concluída descreve a consulta pública de marcas daquele CNPJ na data
indicada; não é certidão de todos os direitos, nem abrange processos sigilosos,
patentes ou decisões judiciais. Matriz e filiais são consultadas pelo CNPJ
informado, sem atribuição automática de direitos entre documentos distintos.

Em **Busca de marcas → Investigação de marcas**, informe de 2 a 6 CNPJs distintos.
Use **Adicionar empresa** para incluir mais titulares. A marca e o contexto são
opcionais. Uma marca restringe as fichas detalhadas e os pares de nomes analisados.
O resumo ainda indica pedidos pendentes fora do foco. O relatório separa os atos
de transferência, indeferimentos com referências internas ou externas e
aproximações históricas e atuais. Não infere licença, grupo societário ou infração.

A interface envia uma solicitação autenticada a `POST /api/inpi-compare` com
`action: generate`. O Worker usa o alarme já existente para montar PDF e HTML
mesmo sem navegador aberto. **Abrir último relatório** usa `action: latest` com
o UID da autenticação Firebase, nunca com dados de identidade do corpo.
O último resultado de cada conta é privado por 24 horas e substituído no novo
pedido. O alarme remove registros expirados. Até 20 relatórios por dia no serviço,
além da franquia compartilhada de descoberta. Se a consulta ainda estiver
incompleta após 15 minutos ou faltar margem de escrita, o relatório indica
cobertura parcial. A coleta continua e o usuário pode gerar nova versão.
Sem action, a API mantém a comparação imediata dos dados disponíveis.

São até 120 processos por CNPJ e 100 exemplos distribuídos pelos pares. Até
três fichas de referências externas, duas especificações nacionais ausentes
em cache antigo e dez artes JPEG oficiais são consultadas dentro da margem
de 500 etapas diárias. Limites de 256 kB por imagem e 900 mil caracteres
base64 no total. A imagem fica incorporada ao PDF e ao HTML quando disponível.
O leitor compara os elementos visuais. Não há reconhecimento automático de
logotipos, consulta de contratos, pesquisa societária nem processamento por IA.
O PDF usa fonte de 14,5 pontos no texto e pode resumir inventários extensos.
Se a saída compactada exceder 1,75 MB, o serviço pede um recorte menor.
Não há escrita na carteira, envio externo do relatório nem alteração dos backups.

## Investigação e triagem de risco

Selecione **Investigar e gerar relatório**. A linha do tempo cruza as fichas
selecionadas por data, empresa, processo e RPI. Os filtros da tela não alteram
os arquivos. A data de vigência futura é uma previsão. A cronologia aproveita
até 100 publicações por ficha. O limite diminui com o tamanho da seleção,
dividindo 300 publicações entre as fichas com um mínimo de cinco por ficha
quando disponíveis. O PDF compacto usa até 20 marcos e 15 comparações.

A versão 1 do índice ordena os exemplos exibidos e assinala amostras parciais.
Os pontos internos de nome (25), som (15), classe (12), itens idênticos (8),
depósito anterior (10), situação (10) e citação entre os processos em um
indeferimento (5) compõem a pontuação observada. A revisão da arte (15) fica
pendente. A soma do observado com os pesos não avaliados dá o teto teórico.
Ficha desatualizada, titularidade incerta ou situação indeterminada deixam o
par inconclusivo. Casos históricos ficam separados e sem nota de risco atual.

Abaixo de 25 pontos a prioridade só é baixa quando o teto também fica abaixo
de 25. A partir de 25 há atenção, de 50 investigação recomendada e de 75
investigação prioritária. O índice é uma heurística de revisão interna, sem
calibração estatística ou chancela do INPI. Confira as fontes, os produtos,
as apresentações e os recursos. A ausência de coincidências entre os CNPJs
não determina disponibilidade. A versão 3 do relatório usa o mesmo
armazenamento, orçamento e prazo de expiração. Relatórios anteriores continuam
legíveis até expirar.

## Perfis complementares anteriores

Na página **Busca de marcas**, informe o CNPJ em **Processos da empresa**. A
consulta exige a mesma sessão Firebase das demais buscas. O formulário aceita
CNPJ numérico ou alfanumérico, com ou sem máscara, validando os dois DVs segundo
o [manual da Receita Federal](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj/manual-dv-cnpj.pdf).

O Pages encaminha `POST /api/inpi-search` com `{cnpj, after?, limit?}` ao Worker
privado existente. O catálogo SQLite usa `profile_document(document,number)`;
não percorre todos os blocos nem consulta uma IA. Até 30 resultados por página,
com cursor por número. Enquanto a descoberta estiver pendente, uma lista vazia
nunca é apresentada como ausência confirmada no INPI.

## Fontes e atualização

Os perfis complementares são persistidos no mesmo Durable Object do catálogo,
em tabela separada dos blocos/RPIs. Não contam como novas edições e não alteram
seus totais, lotes em preparação ou bookmarks anteriores.

O operador cadastra somente vínculos CNPJ/titular previamente conferidos por
`POST /profiles/import`, privado e autenticado com a credencial de serviço já
existente. O corpo contém `document`, `owner`, `evidence:[{url,note}]` e até dez
`processes:[{number,url}]`. Não há essa operação na API pública do Pages.
O cadastro recusa CNPJ inválido, duplicatas, alteração de vínculo divergente e
fontes fora dos destinos permitidos. Os fatos do processo são lidos em nuvem
da página pública específica do MarcasApp; número e titular precisam conferir.
Nenhum registro real, CNPJ ou credencial deve ser acrescentado ao código, aos
exemplos públicos ou à CI.

O adaptador conserva situação, datas expressas, classes, especificação e os
andamentos exibidos pela fonte. Não calcula vigência pela data de concessão,
não infere ausência de recurso e não transforma o cadastro complementar em
confirmação oficial. Os resultados mostram a fonte e o horário de leitura,
evidências do vínculo e avisos de indisponibilidade ou conferência atrasada.

O alarme persistente existente atualiza no máximo um perfil vencido por
execução, a cada 24 horas por processo. Em falha mantém o último conteúdo,
marca o aviso e aguarda seis horas. Durante preparação ativa de RPI, prioriza a
carga histórica. As leituras do usuário usam o conteúdo persistido e não
disparam novas raspagens. Mudança de titular na fonte impede a atualização
automática do vínculo, que requer revisão.

As próximas RPIs conservam os atributos oficiais `data-deposito`,
`data-concessao` e `data-vigencia`. Na apresentação de um perfil, despachos
importados mais recentes complementam o histórico; situação ou datas oficiais
expressas têm prioridade. Divergência de titular gera alerta. Um despacho
novo sem interpretação segura deixa a situação a confirmar.

## Continuidade, custo e retorno

Não há recurso, serviço pago, plano, agenda GitHub ou secret novo. A consulta
usa o Worker, Pages, autenticação e SQLite existentes. O limite de gravações
compartilhado permanece inalterado. Importação e atualização de perfis exigem
margem dentro do teto conservador de 45.000 linhas/dia e armazenamento abaixo
de 750 MB, contabilizando também as escritas dos índices. A admissão não
redefine o orçamento da carga histórica. O cadastro registra um bookmark de
recuperação antes de confirmar os perfis, de forma atômica.

A alteração de schema é aditiva. Reverter o código preserva as tabelas e os
perfis; não se excluem ou restauram dados como parte do retorno. Os backups
existentes permanecem intactos. Valide com SQLite real, falha da fonte,
persistência após reinício, isolamento por CNPJ, paginação, rejeição anônima e
uma consulta autenticada em produção. Os resultados desta consulta não
garantem levantamento exaustivo de todos os direitos do titular no INPI.
