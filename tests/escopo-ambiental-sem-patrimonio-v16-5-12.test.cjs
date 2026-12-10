'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

test('inventário de tombos não aparece mais nas telas do CJV', () => {
  const html = read('index.html');
  assert.doesNotMatch(html, /overviewAssetsBtn|assetModal|assetForm|patrimony-action|patrimonio\.js/);
  assert.match(html, /overviewAuditsBtn/);
  assert.match(html, /energyOverview|waterOverview/);
});

test('o mapa não emite mais evento de inventário patrimonial', () => {
  const app = read('app.js');
  assert.doesNotMatch(app, /campus:patrimony-open|patrimony-action/);
  assert.match(app, /audit-history-action/);
});

test('o cache offline não carrega a funcionalidade que saiu do escopo', () => {
  const sw = read('sw.js');
  assert.doesNotMatch(sw, /patrimonio\.js/);
  assert.match(sw, /const CACHE_NAME = 'campus-auditoria-v[0-9-]+[a-z-]+'/);
  assert.match(sw, /audit-app\.js/);
});

test('equipamentos ambientais e o histórico de auditorias permanecem', () => {
  const auditData = read('audit-data.js');
  const html = read('index.html');
  assert.match(auditData, /equipment/);
  assert.match(auditData, /lighting/);
  assert.match(html, /auditContent/);
});

test('arquivo legado continua preservado sem ser carregado no site', () => {
  const legacy=read('patrimonio.js');
  assert.match(legacy, /campus-jorge-vassilakis-patrimonio-auxiliar/);
  assert.doesNotMatch(read('index.html'), /<script src="patrimonio\.js"/);
});
