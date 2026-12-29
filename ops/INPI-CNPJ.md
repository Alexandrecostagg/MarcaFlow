# Consulta por CNPJ

Na página **Busca de marcas**, informe o CNPJ em **Processos da empresa**. A
consulta exige a mesma sessão Firebase das demais buscas. O formulário aceita
CNPJ numérico ou alfanumérico, com ou sem máscara, validando os dois DVs segundo
o [manual da Receita Federal](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj/manual-dv-cnpj.pdf).

O Pages encaminha `POST /api/inpi-search` com `{cnpj, after?, limit?}` ao Worker
privado existente. O catálogo SQLite usa `profile_document(document,number)`;
não percorre todos os blocos nem consulta uma IA. Até 30 resultados por página,
com cursor por número. Um CNPJ sem vínculo conhecido retorna uma lista vazia e
um aviso de cobertura parcial; não se conclui que a empresa não tenha marcas.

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
