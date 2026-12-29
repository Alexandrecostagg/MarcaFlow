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

Na mesma página, **Comparar duas empresas** recebe dois CNPJs, termo de marca
opcional e contexto fornecido pelo usuário. O relatório é produzido no Worker,
sem IA, usa até 120 processos por empresa e sinaliza a truncagem. Compara nomes
e classes de forma explicativa, sem concluir infração. Até três números citados
nos despachos podem ter sua ficha oficial confirmada e armazenada, sem
inventar seu CNPJ ou atribuí-los às empresas comparadas. A exportação HTML
contém fontes, datas, cobertura e limitações; pode ser impressa pelo navegador.
Não há envio de notificações jurídicas, compartilhamento com terceiros ou
mudança de plano como parte dessa operação.

`POST /api/inpi-compare` exige Firebase JWT e encaminha somente documentos,
termo e contexto limitado ao binding privado. O GET de busca continua somente
leitura; descoberta é iniciada por POST. Consulta e relatório não gravam dados
da carteira no Firestore. Os registros históricos e backups são preservados.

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
