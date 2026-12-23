# Coleta da carteira real de marcas

Preencha `modelo-carteira-marcas.csv` com uma linha por processo. Salve-o em CSV separado por ponto e vírgula (`;`) e importe-o no painel em **Processos > Importar carteira**.

Os campos obrigatórios para importar são:

- `marca`: sinal exatamente como usado ou apresentado no pedido;
- `titular`: nome completo ou razão social do titular;
- `classes`: classes de Nice, separadas por vírgula;
- `numero_processo`: obrigatório apenas para entrar no monitoramento automático da RPI.

Para uma carteira operacional completa, colete também:

- Titularidade: `cpf_cnpj`, `perfil`, `natureza_juridica`, `atividade_compativel`, contato e e-mail. A atividade deve ser compatível com os produtos/serviços reivindicados.
- Desconto INPI: use `categoria_desconto_inpi` com um dos valores: `pessoa_natural`, `mei`, `microempresa`, `epp`, `empresa_simples_inovacao`, `ict`, `sem_fins_lucrativos`, `orgao_publico`, `hipossuficiente`, `pcd`, `nao_elegivel` ou `a_confirmar`. Para pessoa natural, preencha `pf_sem_participacao_no_ramo` com `Sim` somente após a confirmação aplicável. Em cotitularidade, informe `cotitulares_elegiveis` como `Sim`, `Não` ou `A confirmar`; o desconto só é aplicável se todos fizerem jus a ele. Registre a evidência em `comprovante_desconto`.
- Escopo do pedido: `apresentacao`, `natureza`, `produtos_servicos`, `canais_venda`, `area_atuacao` e `logo_arquivo` quando houver elemento gráfico.
- Situação processual: `etapa`, `status`, `data_deposito`, `ultima_rpi`, despacho, publicação, próxima ação e os dois prazos.
- Análise: `risco_anterioridade` e `observacoes`, inclusive marcas semelhantes, oposição, exigência e documentos pendentes.

Use datas no formato `AAAA-MM-DD`. Datas de depósito, última publicação e prazos devem existir no calendário: por exemplo, `2028-02-29` é aceito e `2026-02-30` é rejeitado. Uma data inválida interrompe a importação inteira antes de alterar a carteira. Em atualizações JSON, valores nulos e vazios preservam as datas já cadastradas. Para cada prazo, registre `prazo_legal` (data oficial) e `prazo_interno` (em regra, pelo menos cinco dias antes; para prazo legal de cinco dias, um dia antes).

Não preencha uma linha de processo ainda inexistente no INPI com número fictício. Processos sem número ficam organizados no painel, mas não são exportados para o monitor da RPI.

Antes de protocolar, decidir sobre riscos ou cumprir prazo, confirme a publicação na RPI e as fontes oficiais atuais do INPI. O painel e a planilha são controles operacionais, não parecer jurídico.

O painel usa taxa integral enquanto o enquadramento estiver pendente. Para os grupos com redução de 50%, a confirmação é feita no cadastro/e-INPI; para pessoa física hipossuficiente ou PcD, a estimativa de 100% fica restrita aos serviços de entrada elegíveis e exige conferência no INPI.

## Pedidos do ia-Marcas (Portaria INPI/PR nº 106/2026)

No **ia-Marcas**, um mesmo preenchimento pode abranger várias classes de Nice, mas o INPI gera **um número de pedido e uma GRU próprios para cada classe**. Ao preencher o CSV:

- Mantenha **uma linha por número de processo**, com a sua respectiva classe (`classes` ou `classe_de_nice`).
- Duas classes da mesma marca com números de processo diferentes **não devem** ser agrupadas em uma única linha; o importador identifica cada processo pelo número (`numero_processo` ou `numero_do_pedido`), não pelo nome da marca.
- Use `status` como `Pagamento pendente` enquanto a GRU emitida ao final do protocolo aguardar quitação, ou `Protocolado` após confirmar o pagamento dentro do vencimento (sem pagamento tempestivo, o pedido é considerado inexistente nos termos do art. 157 da LPI).

## Atualizar uma carteira existente

Quando o número do processo já está cadastrado, a importação atualiza esse mesmo registro. Campos opcionais ausentes ou vazios preservam os valores existentes, incluindo status, prazos, observações e última publicação RPI. Campos preenchidos no arquivo substituem os correspondentes no cadastro. Para apagar um campo, use a edição do processo no painel.

Mantenha o número do processo ao reimportar para permitir essa identificação. Registros sem número são tratados como novos; não é seguro identificá-los somente pelo nome da marca. Faça uma exportação antes de atualizar dados em lote.

## Titulares com o mesmo nome

Se CPF/CNPJ estiver preenchido, ele identifica o cliente antes do nome; diferenças de pontuação não criam outro titular. Documento sem correspondência cria um novo cliente, mesmo que o nome coincida com outro cadastro. Se houver dois clientes com o mesmo documento, revise os cadastros antes de importar.

Sem documento, o nome só é usado quando identifica um único cliente. Em uma reimportação de processo já identificado pelo número, o vínculo existente é mantido se o cliente também corresponder ao nome informado. Outros casos de nomes repetidos interrompem o lote para pedir CPF/CNPJ, sem aplicar parte das linhas. Use documentos em formato de texto para preservar zeros à esquerda. A identificação por documento não verifica a autenticidade nem os dígitos verificadores.
