'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

function setup(options = {}) {
  const nodes = new Map();
  const listeners = new Map();
  const element = id => {
    if (!nodes.has(id)) nodes.set(id, {
      hidden: false,
      textContent: '',
      attributes: {},
      classes: new Set(),
      classList: {
        toggle(name, active) {
          const node = nodes.get(id);
          if (active) node.classes.add(name);
          else node.classes.delete(name);
        }
      },
      setAttribute(name, value) { this.attributes[name] = value; },
      addEventListener(name, fn) { listeners.set(id + ':' + name, fn); }
    });
    return nodes.get(id);
  };
  let reads = 0;
  let authorized = Boolean(options.authorized);
  const context = {
    document: { getElementById: element },
    window: { addEventListener(name, fn) { listeners.set(name, fn); } },
    AUDIT_REMOTE: {
      async getAccess() { return authorized ? { canAudit: true, admin: false } : null; },
      async sessionUser() { return authorized ? { id: 'AUDITOR-A' } : null; }
    },
    AUDIT_STORAGE: {
      async listAudits() { reads++; return options.records || []; }
    },
    AUDIT_SYNC_CORE: {
      isRecoveryAudit(record) { return Boolean(record.conflictOf); }
    },
    AUDIT_DATA: {
      getEnvironmentByMapId(id) { return id === 'sala-1' ? { environmentId: 'SALA-1' } : null; }
    },
    console: { warn() {} }
  };
  vm.runInNewContext(read('campus-insights.js'), context);
  return {
    insights: context.CAMPUS_INSIGHTS, element, listeners,
    reads: () => reads,
    setAuthorized(value) { authorized = value; }
  };
}

test('o percentual geral considera o total de lâmpadas, não a média das salas', () => {
  const { insights } = setup();
  const metrics = insights.summarizeLighting([
    { environmentId: 'SALA-1', status: 'COMPLETED', updatedAt: '2026-12-03',
      data: { lighting: { total: '10', led: '6', fluorescent: '4', other: '0', working: '9' } } },
    { environmentId: 'SALA-2', status: 'COMPLETED', updatedAt: '2026-12-04',
      data: { lighting: { total: '2', led: '2', fluorescent: '0', other: '0', working: '2' } } }
  ]);
  assert.equal(metrics.countedRooms, 2);
  assert.equal(metrics.lamps, 12);
  assert.equal(metrics.led, 8);
  assert.equal(metrics.ledShare, 67);
  assert.equal(metrics.workingShare, 92);
});

test('auditorias antigas, inválidas e registros incompletos não distorcem índices', () => {
  const { insights } = setup();
  const metrics = insights.summarizeLighting([
    { environmentId: 'SALA-1', status: 'IN_PROGRESS', updatedAt: '2026-12-01',
      data: { lighting: { total: '12', led: '12' } } },
    { environmentId: 'SALA-1', status: 'COMPLETED', updatedAt: '2026-12-02',
      data: { lighting: { total: '10', led: '6', fluorescent: '4' } } },
    { environmentId: 'SALA-2', status: 'IN_PROGRESS', updatedAt: '2026-12-03',
      data: { lighting: { total: '3', led: '5' } } },
    { environmentId: 'SALA-3', status: 'IN_PROGRESS', updatedAt: '2026-12-04',
      data: { lighting: { total: '4' } } }
  ]);
  assert.equal(metrics.countedRooms, 2);
  assert.equal(metrics.lamps, 14);
  assert.equal(metrics.led, 6);
  assert.equal(metrics.ledRooms, 1);
  assert.equal(metrics.ledShare, 60);
});

test('zero é contagem real; campo vazio não representa zero', () => {
  const { insights } = setup();
  assert.equal(insights.reading({ total: '0', led: '0', fluorescent: '0' }).total, 0);
  assert.equal(insights.reading({ total: '', led: '0' }), null);
  assert.equal(insights.reading({ total: '3', led: '4' }), null);
  assert.equal(insights.summarizeLighting([
    { environmentId: 'SALA-1', status: 'COMPLETED', data: { lighting: { total: '0', led: '0' } } }
  ]).ledShare, null);
});

test('temas futuros não apresentam estatísticas ou medições fictícias', () => {
  const { insights, element } = setup();
  insights.showTopic('waste');
  assert.equal(element('lightingMetrics').hidden, true);
  assert.equal(element('indicatorTitle').textContent, 'Resíduos e coleta seletiva');
  assert.match(element('indicatorNotice').textContent, /expansão do protótipo/);
  insights.showTopic('lighting');
  assert.equal(element('lightingMetrics').hidden, false);
  assert.equal(element('indicatorTabLighting').attributes['aria-selected'], 'true');
});

test('visitante não lê auditorias locais nem vê contagem de sala', async () => {
  const { insights, element, listeners, reads } = setup({ authorized: false });
  await insights.refresh();
  assert.equal(reads(), 0);
  listeners.get('campus:location-selected')({ detail: { item: { id: 'sala-1' } } });
  assert.equal(element('roomLightingSummary').hidden, false);
  assert.match(element('roomLightingText').textContent, /conta de auditor autorizada/);
  assert.doesNotMatch(element('roomLightingText').textContent, /\b6 LED\b/);
});

test('somente a conta autorizada consulta a prévia da sala', async () => {
  const { insights, element, listeners } = setup({
    authorized: true,
    records: [
      { environmentId: 'SALA-1', ownerId: 'AUDITOR-A', status: 'COMPLETED',
        data: { lighting: { total: '10', led: '6', fluorescent: '4' } } },
      { environmentId: 'SALA-1', ownerId: 'OUTRA-CONTA', status: 'IN_PROGRESS',
        updatedAt: '2099-01-01', data: { lighting: { total: '99', led: '99' } } }
    ]
  });
  await insights.refresh();
  listeners.get('campus:location-selected')({ detail: { item: { id: 'sala-1' } } });
  assert.match(element('roomLightingText').textContent, /10 lâmpada/);
  assert.match(element('roomLightingText').textContent, /60% de LED/);
  assert.doesNotMatch(element('roomLightingText').textContent, /99/);
});

test('a interface apresenta justificativa e preserva o acesso à central', () => {
  const html = read('index.html');
  for (const id of ['indicatorTabLighting', 'indicatorTabWaste', 'indicatorTabWater',
    'indicatorTabClimate', 'indicatorPanel', 'indicatorLedShare',
    'indicatorWorkingShare', 'indicatorCoverage', 'lightingRationale',
    'roomLightingSummary', 'overviewAuditsBtn']) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }
  assert.match(html, /Por que a iluminação foi escolhida/);
  assert.match(html, /eficácia luminosa/);
  assert.doesNotMatch(html, /id="assetModal"/);
});
