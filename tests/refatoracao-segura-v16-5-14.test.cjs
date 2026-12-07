'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
function moduleFrom(file, variable) {
  const context = {};
  vm.runInNewContext(read(file), context);
  return context[variable];
}

test('contagem zero e resposta falsa não desaparecem durante a sincronização', () => {
  const core = moduleFrom('audit-sync-core.js', 'AUDIT_SYNC_CORE');
  assert.equal(core.hasCollectedAnswers({ data: { identification: { date: '2026-12-07', startTime: '09:00' } } }), false);
  assert.equal(core.hasCollectedAnswers({ data: { lighting: { led: 0 } } }), true);
  assert.equal(core.hasCollectedAnswers({ data: { waterWaste: { separation: false } } }), true);
  assert.equal(core.hasMissingCollectedAnswers(
    { data: { lighting: { led: 0 } } },
    { data: { lighting: {} } }
  ), true);
  assert.equal(core.hasMissingCollectedAnswers(
    { data: { lighting: { led: '3' } } },
    { data: { lighting: { led: '3' } } }
  ), false);
});

test('dados privados não entram na versão pública da auditoria', () => {
  const core = moduleFrom('audit-sync-core.js', 'AUDIT_SYNC_CORE');
  const result = core.publicPayload({
    auditId: 'AUDIT-TESTE', environmentId: 'SALA-TESTE', status: 'COMPLETED',
    data: {
      identification: { inspector: 'NOME FICTÍCIO', notes: 'ANOTAÇÃO PRIVADA' },
      lighting: { total: '10', led: '6', notes: 'INFORMAÇÃO PRIVADA' }
    },
    nonConformities: []
  });
  assert.equal(result.data.lighting.total, '10');
  assert.equal(result.data.lighting.led, '6');
  assert.equal(result.data.lighting.notes, undefined);
  assert.equal(result.data.identification, undefined);
  assert.doesNotMatch(JSON.stringify(result), /NOME FICTÍCIO|INFORMAÇÃO PRIVADA|ANOTAÇÃO PRIVADA/);
});

test('a validação continua bloqueando soma de lâmpadas incoerente', () => {
  const validation = moduleFrom('audit-validation.js', 'AUDIT_VALIDATION');
  const errors = validation.sectionErrors('lighting', {
    total: '4', led: '5', fluorescent: '0', other: '0'
  });
  assert.ok(errors.some(error => /ultrapassam o total/i.test(error.message)));
  assert.deepEqual(JSON.parse(JSON.stringify(validation.sectionErrors('lighting', {
    total: '5', led: '3', fluorescent: '2', other: '0'
  }))), []);
});

test('campos numéricos mantêm limites e teclado apropriado para a coleta', () => {
  const code = read('audit-app.js');
  const from = code.indexOf('  const measuredFields = new Set(');
  const to = code.indexOf('  const yesNoNa =', from);
  assert.ok(from !== -1 && to > from);
  const field = new Function(code.slice(from, to) + '\nreturn field;')();
  assert.match(field('total', 'Total', 'number'), /step="1" min="0" inputmode="numeric"/);
  assert.match(field('temperature', 'Temperatura', 'number'), /step="any" min="-50" max="70" inputmode="decimal"/);
  assert.match(field('lux', 'Iluminância', 'number'), /max="200000"/);
  assert.match(field('notes', 'Observações', 'textarea'), /<textarea name="notes"/);
});

test('auditorias concluídas inválidas não chegam à rotina de envio', () => {
  const code = read('audit-remote.js');
  const from = code.indexOf('  function validateCompletedAudit(');
  const to = code.indexOf('  async function syncSharedAuditOnce(', from);
  assert.ok(from >= 0 && to > from);
  const validator = new Function('AUDIT_VALIDATION', code.slice(from, to) +
    '\nreturn validateCompletedAudit;')({
    review: () => ({ valid: false, errors: [{}, {}] })
  });
  assert.doesNotThrow(() => validator({ status: 'DRAFT' }));
  assert.throws(() => validator({ status: 'COMPLETED' }), /2 pendência\(s\)/);
  assert.throws(() => validator({ status: 'COMPLETED' }, true), /conclusão compartilhada/);
  assert.match(code, /validateCompletedAudit\(audit, true\)/);
  assert.match(code, /validateCompletedAudit\(audit\);/);
});

test('salvamento e recuperação mantêm proteção de concorrência', () => {
  const storage = read('audit-storage.js');
  assert.match(storage, /expectedMutationId/);
  assert.match(storage, /saveEvidenceWithAudit/);
  assert.match(storage, /saveRemoteAcknowledgment/);
  assert.match(storage, /hasMissingCollectedAnswers/);
  assert.match(storage, /readBackupSnapshot/);
  assert.match(storage, /UNSENT_STATES/);
  const restore = read('audit-restore.js');
  assert.match(restore, /uniqueIds/);
  assert.match(restore, /readManifest/);
  assert.match(restore, /restore/);
});

test('códigos e painel de dúvidas permanecem disponíveis offline', () => {
  const sw = read('sw.js'), html = read('index.html');
  assert.match(sw, /\.\/audit-app\.js/);
  assert.match(sw, /\.\/audit-remote\.js/);
  assert.match(sw, /\.\/site-help\.js/);
  assert.match(html, /id="helpPanel"/);
  assert.doesNotMatch(html, /<script src="patrimonio\.js"/);
});
