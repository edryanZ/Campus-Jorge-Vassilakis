'use strict';

const CAMPUS_INSIGHTS = (() => {
  const display = {
    energy: document.getElementById('energyOverview'),
    audits: document.getElementById('auditOverview'),
    ledShare: document.getElementById('indicatorLedShare'),
    workingShare: document.getElementById('indicatorWorkingShare'),
    coverage: document.getElementById('indicatorCoverage'),
    title: document.getElementById('indicatorTitle'),
    description: document.getElementById('indicatorDescription'),
    notice: document.getElementById('indicatorNotice'),
    metrics: document.getElementById('lightingMetrics'),
    rationale: document.getElementById('lightingRationale'),
    panel: document.getElementById('indicatorPanel')
  };

  const topics = Object.freeze({
    lighting: {
      title: 'Iluminação dos ambientes',
      description: 'Contagem de lâmpadas, adoção de LED e manutenção nos ambientes avaliados.'
    },
    waste: {
      title: 'Resíduos e coleta seletiva',
      description: 'Módulo em preparação para avaliar lixeiras e segregação por pontos do campus.'
    },
    water: {
      title: 'Uso da água',
      description: 'Possibilidade futura de avaliar instalações, perdas e consumo quando houver dados adequados.'
    },
    climate: {
      title: 'Climatização',
      description: 'Possibilidade futura de avaliar equipamentos e consumo sem exigir esse inventário agora.'
    }
  });

  const topicButtons = {
    lighting: document.getElementById('indicatorTabLighting'),
    waste: document.getElementById('indicatorTabWaste'),
    water: document.getElementById('indicatorTabWater'),
    climate: document.getElementById('indicatorTabClimate')
  };

  const activeStatuses = new Set(['DRAFT', 'IN_PROGRESS', 'COMPLETED']);
  let currentTopic = 'lighting';
  let refreshVersion = 0;
  let authorizedRecords = [];
  let hasPrivateAccess = false;
  let selectedEnvironmentId = null;

  function validCount(value) {
    if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null;
    if (!/^\d+$/.test(String(value ?? '').trim())) return null;
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
  }

  function latestRecords(records = []) {
    const latest = new Map();
    for (const record of records) {
      if (!record?.environmentId || !activeStatuses.has(record.status)) continue;
      const previous = latest.get(record.environmentId);
      if (!previous || String(record.updatedAt || '') > String(previous.updatedAt || '')) {
        latest.set(record.environmentId, record);
      }
    }
    return latest;
  }

  // Resumo legado preservado para compatibilidade com a Central de Auditorias.
  function summarize(records = []) {
    const latest = latestRecords(records);
    let lightingRooms = 0;
    let led = 0;
    let fluorescent = 0;
    let hydraulicRooms = 0;

    for (const record of latest.values()) {
      const lighting = record.data?.lighting || {};
      const ledCount = validCount(lighting.led);
      const fluorescentCount = validCount(lighting.fluorescent);
      if (ledCount !== null || fluorescentCount !== null) {
        lightingRooms++;
        led += ledCount || 0;
        fluorescent += fluorescentCount || 0;
      }

      const water = record.data?.waterWaste || {};
      if (['Sim', 'Não'].includes(water.hasHydraulics) ||
          String(water.hydraulicItems || '').trim() ||
          String(water.waterIssues || '').trim()) hydraulicRooms++;
    }

    return { environments: latest.size, lightingRooms, led, fluorescent, hydraulicRooms };
  }

  function reading(lighting = {}) {
    const total = validCount(lighting.total);
    const led = validCount(lighting.led);
    const fluorescent = validCount(lighting.fluorescent);
    const other = validCount(lighting.other);
    const working = validCount(lighting.working);
    const defective = validCount(lighting.defective);
    if (total === null) return null;

    const types = [led, fluorescent, other].filter(value => value !== null);
    if (types.reduce((sum, value) => sum + value, 0) > total) return null;
    if (working !== null && working > total) return null;
    if (defective !== null && defective > total) return null;
    if (working !== null && defective !== null && working + defective > total) return null;

    return { total, led, fluorescent, other, working, defective };
  }

  function summarizeLighting(records = []) {
    let countedRooms = 0;
    let lamps = 0;
    let led = 0;
    let fluorescent = 0;
    let ledRooms = 0;
    let fluorescentRooms = 0;
    let ledDenominator = 0;
    let functioning = 0;
    let functioningDenominator = 0;

    for (const record of latestRecords(records).values()) {
      const values = reading(record.data?.lighting);
      if (!values) continue;
      countedRooms++;
      lamps += values.total;
      if (values.led !== null) {
        ledRooms++;
        led += values.led;
        ledDenominator += values.total;
      }
      if (values.fluorescent !== null) {
        fluorescentRooms++;
        fluorescent += values.fluorescent;
      }
      if (values.working !== null) {
        functioning += values.working;
        functioningDenominator += values.total;
      }
    }

    return {
      countedRooms, lamps, led, fluorescent, ledRooms, fluorescentRooms,
      ledShare: ledDenominator ? Math.round(led / ledDenominator * 100) : null,
      workingShare: functioningDenominator
        ? Math.round(functioning / functioningDenominator * 100) : null
    };
  }

  function showTopic(topic) {
    if (!topics[topic]) return;
    currentTopic = topic;
    display.title.textContent = topics[topic].title;
    display.description.textContent = topics[topic].description;
    display.metrics.hidden = topic !== 'lighting';
    display.rationale.hidden = topic !== 'lighting';
    display.notice.textContent = topic === 'lighting'
      ? 'Prévia restrita aos registros locais da conta autorizada. Não representa uma avaliação consolidada do campus; coletas não concluídas ainda precisam de revisão.'
      : 'Esta categoria está reservada para expansão do protótipo. Nenhum índice ou medição é atribuído automaticamente.';
    for (const [key, button] of Object.entries(topicButtons)) {
      button?.classList?.toggle('is-active', key === topic);
      button?.setAttribute?.('aria-selected', String(key === topic));
    }
    display.panel?.setAttribute?.('aria-labelledby', 'indicatorTab' +
      (topic === 'waste' ? 'Waste' : topic === 'water' ? 'Water' : topic === 'climate' ? 'Climate' : 'Lighting'));
  }

  function updateRoom() {
    const container = document.getElementById('roomLightingSummary');
    const label = document.getElementById('roomLightingText');
    if (!container || !label) return;
    container.hidden = !selectedEnvironmentId;
    if (!selectedEnvironmentId) return;

    if (!hasPrivateAccess) {
      label.textContent = 'Para consultar registros locais deste ambiente, entre com uma conta de auditor autorizada.';
      return;
    }
    const record = latestRecords(authorizedRecords).get(selectedEnvironmentId);
    const values = reading(record?.data?.lighting);
    if (!values) {
      label.textContent = 'Ainda não há uma contagem de iluminação válida neste dispositivo.';
      return;
    }
    const pieces = [values.total + ' lâmpada(s) contabilizada(s)'];
    if (values.led !== null) pieces.push(values.led + ' LED');
    if (values.fluorescent !== null) pieces.push(values.fluorescent + ' fluorescente(s)');
    if (values.led !== null && values.total > 0)
      pieces.push(Math.round(values.led / values.total * 100) + '% de LED');
    if (values.working !== null && values.total > 0)
      pieces.push(Math.round(values.working / values.total * 100) + '% em funcionamento');
    label.textContent = pieces.join(' · ') + '. Prévia local; a auditoria deve ser revisada.';
  }

  function clear() {
    authorizedRecords = [];
    hasPrivateAccess = false;
    display.energy.textContent = 'Sem registros locais';
    display.audits.textContent = 'Consultar registros';
    display.ledShare.textContent = 'Não calculada';
    display.workingShare.textContent = 'Não calculado';
    display.coverage.textContent = 'Nenhum neste dispositivo';
    updateRoom();
  }

  async function refresh() {
    const requestVersion = ++refreshVersion;
    clear();
    try {
      const access = await AUDIT_REMOTE.getAccess();
      if (requestVersion !== refreshVersion || !access?.canAudit) return;
      const user = await AUDIT_REMOTE.sessionUser();
      if (requestVersion !== refreshVersion || !user) return;
      const records = await AUDIT_STORAGE.listAudits();
      if (requestVersion !== refreshVersion) return;
      authorizedRecords = records.filter(record =>
        !AUDIT_SYNC_CORE.isRecoveryAudit(record) &&
        (access.admin || record.ownerId === user.id)
      );
      hasPrivateAccess = true;
      const summary = summarize(authorizedRecords);
      const lighting = summarizeLighting(authorizedRecords);

      display.audits.textContent = summary.environments
        ? summary.environments + ' ambiente(s) neste dispositivo'
        : 'Sem registros locais';
      display.energy.textContent = lighting.countedRooms
        ? (lighting.ledRooms ? lighting.led + ' LED' : 'LED sem registro') + ' · ' +
          (lighting.fluorescentRooms ? lighting.fluorescent + ' fluorescentes' : 'Fluorescentes sem registro')
        : 'Sem contagens completas';
      display.ledShare.textContent = lighting.ledShare === null
        ? 'Não calculada' : lighting.ledShare + '% (prévia local)';
      display.workingShare.textContent = lighting.workingShare === null
        ? 'Não calculado' : lighting.workingShare + '% (prévia local)';
      display.coverage.textContent = lighting.countedRooms
        ? lighting.countedRooms + ' ambiente(s) com total informado'
        : 'Nenhum neste dispositivo';
      updateRoom();
    } catch (error) {
      if (requestVersion !== refreshVersion) return;
      clear();
      console.warn('[CampusInsights] Resumo indisponível:', error);
    }
  }

  for (const [topic, button] of Object.entries(topicButtons)) {
    button?.addEventListener?.('click', () => showTopic(topic));
  }
  window.addEventListener('campus:location-selected', event => {
    selectedEnvironmentId = AUDIT_DATA.getEnvironmentByMapId(event.detail?.item?.id)
      ?.environmentId || null;
    updateRoom();
  });
  window.addEventListener('audit:access-updated', refresh);
  window.addEventListener('audit:local-updated', refresh);
  window.addEventListener('focus', refresh);

  return Object.freeze({ summarize, summarizeLighting, refresh, clear, showTopic, reading });
})();

globalThis.CAMPUS_INSIGHTS = CAMPUS_INSIGHTS;
