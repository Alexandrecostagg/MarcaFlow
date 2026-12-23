# Chaves de acesso e política do navegador

O Worker inicia com `PASSKEY_ENABLED=false`. Antes de ativar em homologação, configure `PASSKEY_RP_ID` e `PASSKEY_ORIGINS` com o domínio e a lista JSON de origens HTTPS exatas. Configure o endpoint correspondente no cliente e valide a identidade da conta de serviço do Firebase indicada no Worker. Use um projeto Firebase de homologação e contas sintéticas.

Teste cadastro após reautenticação, entrada, remoção, recuperação e as permissões do usuário. Em dispositivos nativos, valide as associações do domínio com o ID e a assinatura do app. A CSP inicial é aplicada em modo de observação. Confirme o header no host que serve o HTML e valide os fluxos existentes antes de habilitar bloqueio.

## Atualização do rascunho em 23/12/2026

O rascunho foi atualizado com a main após a correção de CI/RPI. O cliente também permanece desativado por `PASSKEYS_ENABLED = false`; o modo emulador nunca monta o painel. Foram preservados o transporte transacional, a migração v2, os emuladores, os portais e a versão atual do service worker. A CSP em vigor e a proteção de referrer do portal permanecem; a política adicional continua somente em observação.

Resolver conflitos e passar os testes existentes não homologa passkeys. O PR continua em rascunho e exige os testes específicos de cadastro, entrada, remoção e recuperação antes de ativação ou publicação do Worker. Não habilitar o recurso nem trocar as credenciais de produção como parte desta atualização.
