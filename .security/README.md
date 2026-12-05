# Verificação de segurança — Alexandrecostagg/MarcaFlow

Aplicar a baseline v1 deste monitor. Este roteiro não comprova correção.

1. Leia AGENTS.md e identifique branch padrão, alterações locais, stack, ambientes e versão publicada. Preserve trabalho em andamento.
2. Integre `.security/verification.json` na branch padrão a partir do modelo central. Todos os controles começam `pending`.
3. Implemente/avalie cada controle de `docs/security-baseline.md` e execute testes proporcionais em ambiente isolado: anônimo, usuário A, usuário B, empresas distintas e administrador. Use dados fictícios; cobrança, e-mail e integrações externas em sandbox/desligados.
4. Para cada controle registre status, checked_at UTC, scope, summary sanitizado, source_sha e run_id quando houver CI. Status: pending/pass/fail/not_applicable. N/A exige motivo, data e escopo. Falta de evidência não é aprovação.
5. Para pass no código, source_sha identifica o commit realmente testado. Execute o CI nele e depois registre run_id e o SHA nesse arquivo. O monitor aceita a branch padrão no mesmo SHA ou uma comparação GitHub em que a única alteração posterior seja `.security/verification.json`; qualquer alteração de código/configuração torna a evidência desatualizada. Use um CI que teste o controle específico, não apenas um job genérico verde. O status do CI é conferido; o conteúdo da cobertura continua declarado e deve ser revisado.
6. Ambiente production/provider é declaração revisada: indique o que foi conferido e o commit implantado; CI não comprova produção. Não publique credenciais, tokens, dados pessoais ou dumps. URLs no registro são referências e nunca são visitadas automaticamente.
7. Corrija falhas, reteste, publique sob o fluxo do projeto, confira versão efetiva e renove o registro. Aplicativos nativos exigem distribuição/instalação; PR ou build sozinho não encerra pendência.
8. Não contratar serviços, mudar orçamento, expor ambiente, apagar dados ou desabilitar controles para passar testes. Reaproveite CI e franquia existente; não crie novos agendamentos de Actions por padrão.

O monitor lê JSON e status do GitHub, sem executar código deste projeto. Novos repositórios entram no inventário diário e recebem este roteiro automaticamente no relatório privado, mesmo antes da adesão.

## Foco inicial deste projeto

Priorize Firebase Rules, isolamento de dados de clientes, anexos e fluxos de cadastro.

Roteiro completo: https://github.com/Alexandrecostagg/security-watch/blob/main/docs/security-baseline.md

## Adoção na branch principal

Submeter estes três arquivos ao PR e aos checks obrigatórios existentes. Não reduzir a proteção da main. O manifesto permanece pendente até registrar evidências dos controles.
