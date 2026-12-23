# Extração compatível para as ferramentas Firebase

Pacote local privado, instalado como `tar`, com versão identificada por `marcaflow.1`. O parser é o pacote oficial `tar@8.0.5`, travado sob o alias `tar-modern`. Este diretório não contém um parser nem uma cópia modificada do código upstream.

Firebase CLI 15.37.0 usa criação de arquivos; node-gyp 13.1.0 usa extração por arquivo e por stream Node. Tar 8 recebe `input` como iterável assíncrono. A ponte de `extract()` adapta somente a chamada sem `file`/`input` por `Duplex.from()`, preservando backpressure, erros e as opções do parser corrigido. As demais exportações são as do tar 8; não há promessa de compatibilidade geral com toda a API do tar 7.

`.npmrc` exige `install-links=true` para instalar o pacote local como dependência regular. `overrides.tar=$tar` faz os dois consumidores compartilharem esta implementação. O alias oficial continua presente no lockfile e na auditoria do npm. Não remova a auditoria nem substitua seu limiar para aceitar uma versão vulnerável.

`tests/tar-compat.test.js` exercita as resoluções reais dos consumidores: criação, extração por arquivo/stream, filtros, strip, checksum, falha da origem e rejeição de symlink encadeado que sairia do destino. O caso de symlink falhou antes da correção e passou com tar 8. A instalação de cabeçalhos oficiais pelo node-gyp também foi ensaiada em cache temporário limpo.

Ao atualizar as ferramentas, repetir instalação limpa, testes e emuladores. Remover a ponte quando os consumidores oficiais suportarem a API corrigida diretamente.

Referências: [mudanças do tar 8](https://github.com/isaacs/node-tar/releases/tag/v8.0.0), [aviso de segurança](https://github.com/isaacs/node-tar/security/advisories/GHSA-mhqm-9wj8-w7r4), [Duplex.from](https://nodejs.org/docs/latest-v22.x/api/stream.html#streamduplexfromsrc).
