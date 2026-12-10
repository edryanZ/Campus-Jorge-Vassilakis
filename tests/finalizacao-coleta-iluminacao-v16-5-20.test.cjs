'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
test('amostra usa representantes explícitos A2 C12 D18',()=>{const s=read('sampling-plan.js');for(const id of ['BLOCO-A-SALA-2','BLOCO-C-SALA-12','BLOCO-D-SALA-18'])assert.match(s,new RegExp(id));});
test('cobertura é apresentada como cobertura da amostra',()=>{assert.match(read('index.html'),/Cobertura da amostra/);assert.doesNotMatch(read('index.html'),/Cobertura do campus/);});
test('cache final inclui o plano de amostragem',()=>{const s=read('sw.js');assert.match(s,/v16-5-20-1-homologacao-iluminacao/);assert.match(s,/sampling-plan\.js/);});
test('main não é requisito do pacote de testes',()=>{assert.doesNotMatch(read('docs/HOMOLOGACAO-COLETA-ILUMINACAO.md'),/publicar automaticamente/i);});
