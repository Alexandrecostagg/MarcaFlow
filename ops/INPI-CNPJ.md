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
O último resultado de cada conta é privado e pode aguardar a primeira leitura
por até 24 horas após o preparo. A primeira leitura reduz o prazo restante para
no máximo 15 minutos. Novas leituras não adiam a expiração. Um novo pedido
substitui o anterior. A página mantém a cópia aberta para baixar PDF ou HTML.
A API informa o prazo real em `availableUntil`. Se o orçamento de escrita
estiver esgotado, o prazo anterior continua até a próxima leitura com saldo ou
a expiração. O alarme remove a linha temporária vencida quando houver margem,
sem tocar nas fichas oficiais, índices, alertas, cópias baixadas ou backups. Até 20 relatórios por dia no serviço,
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

## Monitoramento contínuo e central da RPI

Em **Alertas → Novo monitoramento**, cadastre um termo com pelo menos três
caracteres alfanuméricos ou até 20 números de processo. Na investigação, use
**Monitorar esta investigação na RPI** para revisar o termo, as classes de Nice
e os processos selecionados. A ativação é explícita e independe do relatório
temporário. Um link com o fragmento `#monitorar=TERMO&processos=900000001&classes=35`
só preenche o formulário. O fragmento não vai para o servidor na navegação.

A central privada exibe avisos novos e lidos, com filtros por monitoramento e
tipo. A referência inicial usa o último ato já conhecido por ficha oficial.
Ela não dispara um aviso retroativo. A vigilância considera edições posteriores
à última confirmada ou à edição já em preparação no momento da ativação.
Pausar mantém a caixa. Retomar não reprocessa o intervalo pausado. Remover
apaga a regra e seus avisos. A central é independente das configurações de
prazos da carteira. Não há envio por e-mail, push externo ou mensageiros.

O alarme existente do catálogo consulta o portal em intervalos de cerca de
30 minutos. O código lê os registros no fluxo da importação direta ou nos
lotes de preparação. Um rascunho privado no SQLite acompanha o cursor. A
publicação dos avisos ocorre na transação que confirma a edição. Repetições
preservam a leitura e o histórico não gera novas publicações. Despachos
distintos do mesmo processo são preservados. Um aviso de citação distingue
o pedido publicado dos processos explicitamente citados no texto complementar.
O filtro considera o nome normalizado, sua presença em nomes compostos e a
coincidência fonética integral. Classes iguais ou afins aumentam a prioridade
sem excluir outras. Não há reconhecimento de logotipos. O conteúdo disponível
no XML e nas fichas condiciona a cobertura.

A vigência usa apenas datas expressas das fichas oficiais disponíveis ou das
novas publicações dos processos cadastrados. Os marcos internos de revisão
são 365, 180, 90, 30, 7 e 0 dias, por data civil em UTC−3. A criação apresenta
no máximo o marco já atingido mais próximo por processo. O alarme consulta
o índice de datas e confere até cinco regras vencidas por execução. Novas
datas substituem as anteriores nos próximos lembretes. Confirme a situação
na RPI e no pePI antes de agir.

Limites iniciais para proteger a franquia compartilhada

- 8 regras por conta, 32 regras no serviço incluindo pausadas.
- Até 16 ocorrências por regra e edição, priorizando o número acompanhado.
- Até 60 avisos recentes por regra. Descartes ficam sinalizados na central.
- Cadastros e revisões respeitam a margem de 45 mil escritas e 750 MB.
  A importação preserva seu próprio orçamento. A central não usa IA, D1,
  varredura de todo o catálogo por usuário ou novo agendamento.
- A API autenticada `POST /api/inpi-watches` usa o UID verificado no Pages.
  Dados da central não são adicionados ao arquivo da carteira nem ao cache
  público. Os backups existentes permanecem independentes. A tabela é
  aditiva. Para retorno, preserve a tabela e conclua os lotes antes de
  reverter o código para evitar lacunas no processamento dos avisos.
