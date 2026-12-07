'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

function loadHelp() {
  const context = {};
  vm.runInNewContext(read('site-help.js'), context);
  return context.CJV_HELP;
}

test('assistente de dúvidas responde aos assuntos previstos', () => {
  const help = loadHelp();
  const questions = [
    ['Para que serve o site?', 'site'],
    ['Como encontro uma sala no mapa?', 'map'],
    ['Como registrar lâmpadas LED?', 'lighting'],
    ['Como verificar os indicadores?', 'indicators'],
    ['Como registrar resíduos?', 'waste'],
    ['O consumo de energia usa kWh?', 'energy'],
    ['Como saber se salvou minha auditoria?', 'sync'],
    ['Como faço um backup das fotos?', 'backup'],
    ['Este chatbot usa inteligência artificial?', 'guide']
  ];

  for (const [question, expectedTopic] of questions) {
    assert.equal(help.resolve(question)?.id, expectedTopic, question);
    assert.ok(help.answer(question).length > 35);
  }
});

test('perguntas sem assunto conhecido não recebem respostas inventadas', () => {
  const help = loadHelp();
  assert.equal(help.resolve('Qual a previsão do tempo amanhã?'), null);
  assert.match(help.answer('Qual a previsão do tempo amanhã?'), /tente perguntar/i);
  assert.match(help.answer('  '), /Escreva sua dúvida/i);
});

test('termos com acentos têm a mesma interpretação', () => {
  const help = loadHelp();
  assert.equal(help.resolve('Como registrar resíduos?')?.id, 'waste');
  assert.equal(help.resolve('Como registrar residuos?')?.id, 'waste');
});

test('o painel de dúvidas está integrado sem solicitar dados privados', () => {
  const html = read('index.html');
  const help = read('site-help.js');
  const sw = read('sw.js');

  for (const id of ['helpToggle', 'helpPanel', 'helpClose', 'helpMessages',
    'helpQuestions', 'helpForm', 'helpQuestion']) {
    assert.match(html, new RegExp('id="' + id + '"'));
  }

  assert.match(html, /<script src="site-help\.js"><\/script>/);
  assert.match(sw, /'\.\/site-help\.js'/);
  assert.doesNotMatch(help, /\bfetch\s*\(|XMLHttpRequest|localStorage|sessionStorage|AUDIT_STORAGE|AUDIT_REMOTE|supabase/i);
});

function loadInsights() {
  const display = {};
  const context = {
    document: {
      getElementById(id) {
        return display[id] ||= { textContent: '' };
      }
    },
    window: { addEventListener() {} }
  };
  vm.runInNewContext(read('campus-insights.js'), context);
  return context.CAMPUS_INSIGHTS;
}

test('refatoração dos indicadores mantém a seleção da revisão mais recente', () => {
  const insights = loadInsights();
  const records = [
    { environmentId: 'SALA-1', status: 'IN_PROGRESS', updatedAt: '2026-12-01',
      data: { lighting: { led: '4', fluorescent: '2' } } },
    { environmentId: 'SALA-1', status: 'COMPLETED', updatedAt: '2026-12-03',
      data: { lighting: { led: '6', fluorescent: '1' }, waterWaste: { hasHydraulics: 'Sim' } } },
    { environmentId: 'SALA-2', status: 'DRAFT', updatedAt: '2026-12-02',
      data: { lighting: { led: '0', fluorescent: '3' }, waterWaste: { hasHydraulics: 'Não' } } },
    { environmentId: 'INVALIDO', status: 'ERROR', updatedAt: '2026-12-04',
      data: { lighting: { led: '999' } } }
  ];
  const result = insights.summarize(records);
  assert.deepEqual(JSON.parse(JSON.stringify(result)), {
    environments: 2,
    lightingRooms: 2,
    led: 6,
    fluorescent: 4,
    hydraulicRooms: 2
  });
});

test('indicadores preservam ausência de dados em vez de criar registros', () => {
  const result = loadInsights().summarize([]);
  assert.equal(result.environments, 0);
  assert.equal(result.lightingRooms, 0);
  assert.equal(result.hydraulicRooms, 0);
});
