// Copia a planta da casa do app para o servidor (os dois usam o mesmo arquivo).
const fs = require('fs');
const path = require('path');
fs.copyFileSync(path.join(__dirname, '../renderer/casa.js'), path.join(__dirname, '../../server/src/casa.js'));
console.log('server/src/casa.js atualizado');
