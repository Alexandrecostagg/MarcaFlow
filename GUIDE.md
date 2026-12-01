# Operação, homologação e recuperação

## Fluxo diário

1. Entre na conta correta, ou trabalhe conscientemente em **Modo local**.
2. Cadastre o cliente e o processo; informe classes, situação e próxima ação.
3. Para importação, use o CSV descrito em `importacoes/INSTRUCOES-COLETA-CARTEIRA.md`. Um arquivo inválido não aplica uma carteira parcialmente importada.
4. Importe XML oficial em **Monitor RPI**, ou o JSON do monitor Python. Reimportar um despacho não o duplica; publicações antigas não regridem o status mais recente.
5. Confirme a publicação no PDF oficial. Prazos sugeridos por código/nome de despacho exigem revisão humana.
6. Use **Financeiro** para lançamentos e **Exportar dados** para baixar uma cópia completa. Metadados de documentos não incluem os arquivos originais.

## Indicador de sincronização

- **Modo local:** dados pertencem ao modo local deste navegador.
- **Carregando conta:** aguarde antes de editar.
- **Alterações pendentes / Salvando:** existe uma cópia local; a confirmação remota ainda não terminou.
- **Sincronizado:** o servidor confirmou a revisão, ou a carteira remota foi carregada.
- **Sem sincronização:** verifique acesso/conexão e use **Tentar sincronizar**. A fila permanece no dispositivo.
- **Conflito de versões:** exporte as alterações locais, carregue a versão da nuvem e reintroduza conscientemente o que faltar. Não há sobrescrita automática do trabalho de outro dispositivo.

O cache e as cópias automáticas são separados por UID. Cada aba mantém sua própria fila pendente; alterações de outra aba não sobrescrevem esses rascunhos. Rascunhos de abas encerradas podem ser exportados pelo aviso de recuperação da conta. Sair encerra a assinatura remota, limpa os formulários e retira da memória a carteira autenticada; o cache da conta permanece para recuperação posterior. Isso não protege dados locais contra alguém que tenha acesso ao perfil/disco do navegador. Use perfis de sistema separados em dispositivos compartilhados.

Os dados antigos não tinham identificação confiável de proprietário. O botão **Exportar dados anteriores** baixa a versão anterior e o financeiro antigo, sem removê-los. Restaure esse arquivo somente na conta escolhida pelo responsável.

## Compartilhamento

No detalhe do processo, **Compartilhar acompanhamento por 24h** cria uma cópia dos processos do cliente. O link é uma credencial de leitura: envie-o apenas ao destinatário pretendido. Ele não contém CPF/CNPJ, contatos, notas privadas, documentos ou financeiro. Alterações posteriores exigem um novo link. **Revogar links do cliente** encerra os links registrados; todos também expiram no servidor.

## Backup e recuperação

As sete cópias locais válidas são convenientes para recuperação rápida; ficam no mesmo dispositivo. O backup externo ainda precisa de destino privado, responsável, frequência, retenção e teto de custo definidos para este projeto.

As ferramentas abaixo recebem o JSON exportado pela aplicação. Elas não exportam automaticamente toda a base Firestore de uma organização, os usuários do Firebase Auth nem arquivos externos. O script de criptografia usa somente a chave pública. A chave privada deve ficar fora do projeto, do gerador e do destino das cópias, com uma cópia independente para recuperação.

```sh
# Gerar as chaves em local seguro, fora do repositório; guardar a privada independentemente.
openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:3072 -out privada.pem
openssl pkey -in privada.pem -pubout -out publica.pem

# O nome de saída deve ser único. O arquivo nunca é sobrescrito.
npm run backup -- --input exportado.json --public-key publica.pem --out copia-2026-12-01.mfbak

# Ensaio isolado: verificar recibo, autenticação criptográfica e formato.
node scripts/restore-backup.js --input copia-2026-12-01.mfbak --private-key privada.pem --out restaurado.json
```

A cópia usa AES-256-GCM, chave envolvida com RSA-OAEP-SHA256 e recibo SHA-256 lido de volta após a gravação. Em transferência para outro destino, confira novamente o arquivo e o recibo baixados. O agendamento externo não está ativado.

Para o ensaio da aplicação: abra um perfil descartável em modo local, restaure `restaurado.json` e confira clientes, processos, documentos referenciados, movimentações e financeiro. Bloqueie compartilhamento, login de produção e integrações reais durante esse ensaio. Remova os temporários em claro e encerre o ambiente descartável ao concluir. Registre tamanho, duração, cobertura e perdas aceitáveis; os testes sintéticos não estabelecem RPO/RTO de produção.

## Homologação e retorno

A CI usa o emulador `demo-marcaflow`. O frontend local aponta para a configuração Firebase existente, mas testes de código não usam essa configuração remota. Para homologação autenticada no navegador, use um projeto Firebase separado, contas sintéticas, configuração correspondente e regras desta branch.

Antes de publicar: exportar as carteiras reais, confirmar recuperação fora do dispositivo, validar duas contas e dois navegadores na homologação, revisar o diff e então executar a publicação controlada. O deploy falha se as credenciais estiverem ausentes ou se a versão live não corresponder ao build.

Retorno: preservar os caches e filas pendentes; selecionar o commit anterior e suas regras; avaliar compatibilidade dos dados antes de reverter. Nunca restaurar um JSON sobre produção como tentativa de conserto sem identificar proprietário e alterações posteriores. A migração do cache é não destrutiva; a chave antiga não foi removida.

## Estado das frentes operacionais

| Frente | Evidência e pendência |
|---|---|
| Banco e recuperação | Firestore identificado; transações e restauração sintética testadas. Backup gerenciado/PITR, cópia de toda a base e destino externo ainda não verificados/ativados. |
| Arquivos e chaves | A aplicação registra metadados; anexos originais externos e chaves administrativas exigem inventário do responsável. Chaves de ensaio não são chaves de produção. |
| Homologação | Emulador isolado e fixtures sintéticas. Falta validar projeto remoto de homologação e suas contas. |
| Monitoramento | `/api/health` mede liveness; build identifica commit/hash. Monitor independente, canal de alerta e atraso de backup aguardam definição. |
| Publicação | Checks implementados; deploy explícito e confirmação de versão. A main está protegida com os quatro checks obrigatórios. Credenciais e liberação operacional ainda precisam ser conferidas no GitHub. |
| Continuidade | Fila sobrevive a falhas e recarregamentos; cache é por conta. Dispositivo, autenticação, região/plano e conexão continuam dependências da operação. |
| Acessos e incidentes | Regras por proprietário, logs anexados à transação, links revogáveis e expiração. Recuperação/MFA administrativo e responsável por incidentes ainda precisam ser confirmados. |

## Cobertura da modernização

- Componentes/responsividade: eventos de formulários corrigidos; financeiro editável e navegação existente preservada. Novas abas/accordions/container queries não são necessários para esses fluxos.
- Modais/ajuda: mantidos os dialogs nativos; formulários são limpos na troca de conta. Não foram introduzidos popovers ou dependências de posicionamento.
- Desempenho: build e metadados verificáveis; processamento de RPI preserva fluxo em Python. Não há medição comparável de INP/LCP/CLS em produção, portanto não há promessa de melhoria de Core Web Vitals.
- Segurança/autenticação: isolamento, conflitos, validação de tokens/payloads, portal e CSP de scripts testados no escopo local/emulador. Passkeys permanecem opcionais no PR #1, sem ativação nesta entrega.

## Próximas decisões

Definir destino privado e frequência de backup, responsável/canal de incidentes e metas de RPO/RTO. Validar homologação e credenciais de publicação. Para carteiras acima de 900 KB, planejar migração por entidade com compatibilidade e restauração comprovadas. A integração automática com o INPI depende de uma interface oficial confirmada; o fluxo atual é RPI e consulta assistida.
