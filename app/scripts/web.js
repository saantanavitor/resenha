// Monta a versão do navegador (celular) em dist-web/, a partir dos mesmos arquivos do app.
// Vai para a pasta app/ do site (branch gh-pages).
const fs = require('fs');
const path = require('path');
const raiz = path.join(__dirname, '..');
const saida = process.argv[2] ? path.resolve(process.argv[2]) : path.join(raiz, 'dist-web');
const { version } = require('../package.json');

fs.rmSync(saida, { recursive: true, force: true });
fs.cpSync(path.join(raiz, 'renderer'), saida, { recursive: true });
fs.cpSync(path.join(raiz, 'build/web'), saida, { recursive: true });
const { servidor, web } = JSON.parse(fs.readFileSync(path.join(raiz, 'config.json'), 'utf8'));
fs.writeFileSync(path.join(saida, 'config.json'), JSON.stringify({ servidor, web, versao: version }));
fs.writeFileSync(path.join(saida, 'manifest.webmanifest'), JSON.stringify({
  name: 'Resenha', short_name: 'Resenha', lang: 'pt-BR', start_url: './', scope: './', display: 'standalone',
  background_color: '#2b1d2f', theme_color: '#2b1d2f',
  icons: [192, 512].map((n) => ({ src: `icone-${n}.png`, sizes: `${n}x${n}`, type: 'image/png', purpose: 'any maskable' })),
}));

// A versão no endereço evita misturar arquivos velhos do cache com novos.
const pagina = path.join(saida, 'index.html');
const html = fs.readFileSync(pagina, 'utf8')
  .replace(/(<script src="|<link rel="stylesheet" href=")([\w-]+\.(?:js|css))"/g, `$1$2?v=${version}"`)
  .replace('<title>', `<link rel="manifest" href="manifest.webmanifest">
<link rel="icon" href="icone-192.png">
<link rel="apple-touch-icon" href="icone-180.png">
<meta name="theme-color" content="#2b1d2f">
<meta name="robots" content="noindex">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Resenha">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<title>`);
fs.writeFileSync(pagina, html);
console.log(`dist-web ${version}: ${fs.readdirSync(saida).length} arquivos`);
