const { Duplex } = require('node:stream');
const modern = require('tar-modern');

// node-gyp ainda fornece os bytes por pipeline; tar 8 recebe um AsyncIterable.
// O parser, as validações de caminhos e as opções continuam a cargo de tar 8.
function extract(options = {}, files) {
  if (options.file || options.input !== undefined) return modern.extract(options, files);
  return Duplex.from(async source => { await modern.extract({ ...options, input: source }, files); });
}

module.exports = { ...modern, extract, x: extract };
