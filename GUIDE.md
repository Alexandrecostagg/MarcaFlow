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

As sete cópias locais válidas são convenientes para recuperação rápida; ficam no mesmo dispositivo. Em 01/12/2026 foi autorizada e criada uma cópia manual completa do Firestore e das regras, criptografada em `Documents/Backups/MarcaFlow`, com chave privada separada em `Documents/Chaves_Recuperacao/MarcaFlow`. O recibo foi lido de volta e a recuperação foi comprovada no emulador: dois documentos conferidos, uma carteira aberta pelo adaptador da aplicação e regras anteriores incluídas. O ensaio levou 855 ms após o início do script; não mede o tempo de recuperação de toda a operação. Essa cópia local não protege contra perda do computador. Cópia fora do dispositivo, responsável, frequência, retenção e teto de custo seguem pendentes.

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

Para a base completa, `node scripts/backup-firestore.js --public-key publica.pem --out nome-unico.mfbak` usa a sessão Firebase CLI existente e lê todas as coleções/subcoleções com paginação em um único `readTime`, incluindo documentos sem pai materializado. Guarda as regras anteriores na mesma cifra, sem arquivo intermediário em claro. Limites preventivos: 5.000 documentos e 5 MB de conteúdo descomprimido; excedê-los interrompe a cópia. Não inclui usuários do Firebase Auth nem anexos externos.

O ensaio completo exige o emulador em `127.0.0.1:8088`: `firebase emulators:exec --only firestore --project demo-marcaflow "node scripts/verify-firestore-recovery.js --backup copia.mfbak --private-key privada.pem"`. O script confere recibo, autenticação criptográfica, restaura os campos, compara cada documento e abre carteiras pelo adaptador da aplicação com as regras novas. Só aceita o emulador local e apaga os dados descartáveis ao terminar. Nunca restaura produção.

Para o ensaio da aplicação: abra um perfil descartável em modo local, restaure `restaurado.json` e confira clientes, processos, documentos referenciados, movimentações e financeiro. Bloqueie compartilhamento, login de produção e integrações reais durante esse ensaio. Remova os temporários em claro e encerre o ambiente descartável ao concluir. Registre tamanho, duração, cobertura e perdas aceitáveis; os testes sintéticos não estabelecem RPO/RTO de produção.

## Homologação e retorno

A CI usa os emuladores Auth/Firestore `demo-marcaflow`. Para homologação autenticada no navegador, execute `npm run dev:emulators` e `npm run dev:homologation`, e abra `http://127.0.0.1:3400/?emulator=1`. Sem a flag explícita o frontend mantém a configuração Firebase existente. Não use credenciais reais no emulador. O modo isolado é bloqueado fora de loopback.

Antes de publicar: conferir a cópia criptografada e seu ensaio isolado, validar contas e sessões independentes, revisar o diff e executar a publicação controlada. Em 01/12/2026 passaram os testes com SDK Auth/Firestore real contra os emuladores: duas sessões, duas contas, escuta remota, isolamento, portal e saída. No navegador, com conta sintética, foram confirmados login, cliente/processo, financeiro persistente após reload e limpeza ao sair, sem erros de console. Isso não mede disponibilidade remota ou recuperação de identidade Firebase Auth. O deploy falha se a autenticação estiver indisponível ou se a versão live não corresponder ao build.

Retorno: preservar os caches e filas pendentes; selecionar o commit anterior e suas regras; avaliar compatibilidade dos dados antes de reverter. Nunca restaurar um JSON sobre produção como tentativa de conserto sem identificar proprietário e alterações posteriores. A migração do cache é não destrutiva; a chave antiga não foi removida.

## Estado das frentes operacionais

| Frente | Evidência e pendência |
|---|---|
| Banco e recuperação | Firestore Standard em `southamerica-east1`, free tier; PITR desativado e retenção de versões de 1h conferidos via API. Cópia completa local criptografada e ensaio real comprovados em 01/12/2026. Cópia fora do computador e rotina recorrente pendentes. |
| Arquivos e chaves | A aplicação registra metadados; anexos originais externos e chaves administrativas exigem inventário do responsável. Chaves de ensaio não são chaves de produção. |
| Homologação | Auth/Firestore locais com projeto fictício, SDK com duas contas/sessões e navegador autenticado validados. Não foi criado projeto remoto adicional. |
| Monitoramento | `/api/health` mede liveness; build identifica commit/hash. Monitor independente, canal de alerta e atraso de backup aguardam definição. |
| Publicação | Main protegida com quatro checks obrigatórios. Firebase CLI e Wrangler autenticados no projeto/conta conferidos. Publicação local explícita disponível; CI não tem segredos de deploy configurados. Deployment anterior registrado para retorno. |
| Continuidade | Fila sobrevive a falhas e recarregamentos; cache é por conta. Dispositivo, autenticação, região/plano e conexão continuam dependências da operação. |
| Acessos e incidentes | Regras por proprietário, logs anexados à transação, links revogáveis e expiração. Recuperação/MFA administrativo e responsável por incidentes ainda precisam ser confirmados. |

## Cobertura da modernização

- Componentes/responsividade: eventos de formulários corrigidos; financeiro editável e navegação existente preservada. Novas abas/accordions/container queries não são necessários para esses fluxos.
- Modais/ajuda: mantidos os dialogs nativos; formulários são limpos na troca de conta. Não foram introduzidos popovers ou dependências de posicionamento.
- Desempenho: build e metadados verificáveis; processamento de RPI preserva fluxo em Python. Não há medição comparável de INP/LCP/CLS em produção, portanto não há promessa de melhoria de Core Web Vitals.
- Segurança/autenticação: isolamento, conflitos, validação de tokens/payloads, portal e CSP de scripts testados no escopo local/emulador. Passkeys permanecem opcionais no PR #1, sem ativação nesta entrega.

## Próximas decisões

Definir cópia privada fora do computador, frequência/retenção de backup, responsável/canal de incidentes e metas de RPO/RTO; guardar uma cópia independente da chave privada. Para carteiras acima de 900 KB, planejar migração por entidade com compatibilidade e restauração comprovadas. A integração automática com o INPI depende de uma interface oficial confirmada; o fluxo atual é RPI e consulta assistida.
