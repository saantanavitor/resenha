// Copia os worklets e modelos de supressão de ruído de @sapphi-red/web-noise-suppressor
// para renderer/vendor/ruido (o app não usa bundler). Rode após atualizar o pacote:
//   npm run vendor
const fs = require('fs');
const path = require('path');

const origem = path.join(__dirname, '..', 'node_modules', '@sapphi-red', 'web-noise-suppressor');
const destino = path.join(__dirname, '..', 'renderer', 'vendor', 'ruido');
const arquivos = {
  'dist/rnnoise/workletProcessor.js': 'rnnoise-worklet.js',
  'dist/gtcrn/workletProcessor.js': 'gtcrn-worklet.js',
  'dist/noiseGate/workletProcessor.js': 'gate-worklet.js',
  'dist/rnnoise.wasm': 'rnnoise.wasm',
  'dist/rnnoise_simd.wasm': 'rnnoise_simd.wasm',
  'dist/gtcrn.wasm': 'gtcrn.wasm',
  LICENSE: 'LICENSE',
};

fs.mkdirSync(destino, { recursive: true });
for (const [de, para] of Object.entries(arquivos)) {
  let conteudo = fs.readFileSync(path.join(origem, de));
  // Tira a referência ao source map (não é copiado).
  if (para.endsWith('.js')) conteudo = Buffer.from(String(conteudo).replace(/\n?\/\/# sourceMappingURL=.*$/m, ''));
  fs.writeFileSync(path.join(destino, para), conteudo);
}
const versao = JSON.parse(fs.readFileSync(path.join(origem, 'package.json'), 'utf8')).version;
fs.writeFileSync(path.join(destino, 'VERSAO.txt'), `@sapphi-red/web-noise-suppressor ${versao}\n`);
console.log(`ruido: ${Object.keys(arquivos).length} arquivos copiados (versão ${versao})`);
