# Conclusão histórica e consulta autenticada

O importador continua no alarme persistente do Worker `marcaflow-inpi-cloud`.
Não se modificam as reservas de gravação, limites, armazenamento ou backups.
Uma falha do portal de RPIs permanece visível, mas deixa de impedir o avanço de
um lote histórico que já estava preparado. Edições não baixadas continuam
dependendo da disponibilidade do INPI e das próximas janelas gratuitas.

O job `history-progress` do monitor existente executa a validação da busca
somente depois de confirmar 31/31 edições do intervalo 2890–2920. A issue 31 só
fecha após um recibo válido. Falhas deixam a issue aberta com o progresso real
e são tentadas novamente pelo mesmo monitor. O recibo é reaproveitado se apenas
o fechamento da issue precisar ser repetido.

Os parâmetros autorizados ficam no secret `INPI_COMPLETION_SEARCH`, sem valores
no repositório. Formato:

```json
{
  "validationId": "11111111-1111-4111-8111-111111111111",
  "number": "900000001",
  "brand": "Marca sintética",
  "classes": ["30"]
}
```

`validationId` deve coincidir com `completionValidationId` da configuração do
monitor. O secret contém somente os parâmetros estritamente autorizados. Não
incluir CNPJ, endereço, telefone, senha ou token de produção. Não imprimir o
secret nem enviar resultados completos para logs, issue, artifacts ou cache.

A validação cria uma identidade sintética no Firebase, chama o endpoint público
autenticado `/api/inpi-search`, comprova um registro de controle e pesquisa o
número e o nome com/sem classes. A identidade é removida em `finally`, inclusive
quando uma consulta falha. Não há gravação no Firestore, chamada de IA ou comando
de importação. O recibo público contém apenas contagens, indicadores e timestamps.

Resultados vazios são resultados válidos, mas nunca são tratados como marca
disponível. `brandNameFound` distingue correspondência nominal de candidatos por
semelhança; filtros de classes podem incluir classes afins. A cobertura de 31
edições não equivale a todo o acervo INPI.

O monitor reutiliza o repositório público e o runner Ubuntu padrão existentes,
sem adicionar job, agendamento, artifact, cache, plano pago ou dependência do Mac.
