// Copia a planta da casa e a sinuca do app para o servidor (os dois usam os mesmos arquivos).
const fs = require('fs');
const path = require('path');
for (const nome of ['casa.js', 'sinuca.js']) fs.copyFileSync(path.join(__dirname, '../renderer', nome), path.join(__dirname, '../../server/src', nome));
console.log('server/src: casa.js e sinuca.js atualizados');
