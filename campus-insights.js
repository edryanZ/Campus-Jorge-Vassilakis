'use strict';

const CAMPUS_INSIGHTS = (() => {
  const display = {
    energy: document.getElementById('energyOverview'),
    water: document.getElementById('waterOverview'),
    audits: document.getElementById('auditOverview')
  };

  const activeStatuses = new Set(['DRAFT', 'IN_PROGRESS', 'COMPLETED']);
  let refreshVersion = 0;

  function validCount(value) {
    if (value === '' || value == null) return null;

    const number = Number(value);
    return Number.isSafeInteger(number) && number >= 0 ? number : null;
  }

  function summarize(records = []) {
    const latestByEnvironment = new Map();

    for (const record of records) {
      if (!record?.environmentId || !activeStatuses.has(record.status)) continue;

      const previous = latestByEnvironment.get(record.environmentId);
      if (!previous || String(record.updatedAt || '') > String(previous.updatedAt || '')) {
        latestByEnvironment.set(record.environmentId, record);
      }
    }

    let lightingRooms = 0;
    let led = 0;
    let fluorescent = 0;
    let hydraulicRooms = 0;

    for (const record of latestByEnvironment.values()) {
      const lighting = record.data?.lighting || {};
      const ledCount = validCount(lighting.led);
      const fluorescentCount = validCount(lighting.fluorescent);

      if (ledCount !== null || fluorescentCount !== null) {
        lightingRooms++;
        led += ledCount || 0;
        fluorescent += fluorescentCount || 0;
      }

      const water = record.data?.waterWaste || {};
      const hasAssessment = ['Sim', 'Não'].includes(water.hasHydraulics) ||
        String(water.hydraulicItems || '').trim() ||
        String(water.waterIssues || '').trim();

      if (hasAssessment) hydraulicRooms++;
    }

    return {
      environments: latestByEnvironment.size,
      lightingRooms,
      led,
      fluorescent,
      hydraulicRooms
    };
  }

  function clear() {
    display.energy.textContent = 'Consumo a mensurar';
    display.water.textContent = 'Consumo a mensurar';
    display.audits.textContent = 'Consultar registros';
  }

  async function refresh() {
    const requestVersion = ++refreshVersion;
    clear();

    try {
      const access = await AUDIT_REMOTE.getAccess();
      if (requestVersion !== refreshVersion || !access?.canAudit) return;

      const user = await AUDIT_REMOTE.sessionUser();
      if (!user || requestVersion !== refreshVersion) return;

      const records = await AUDIT_STORAGE.listAudits();
      if (requestVersion !== refreshVersion) return;

      const visibleRecords = records.filter(record =>
        !AUDIT_SYNC_CORE.isRecoveryAudit(record) &&
        (access.admin || record.ownerId === user.id)
      );
      const summary = summarize(visibleRecords);

      display.audits.textContent = summary.environments
        ? `${summary.environments} ambiente(s) neste dispositivo`
        : 'Sem registros locais';

      display.energy.textContent = summary.lightingRooms
        ? `${summary.led} LED · ${summary.fluorescent} fluorescentes (locais)`
        : 'Iluminação não levantada aqui';

      display.water.textContent = summary.hydraulicRooms
        ? `${summary.hydraulicRooms} ambiente(s) com dados hidráulicos`
        : 'Instalações não levantadas aqui';
    } catch (error) {
      if (requestVersion !== refreshVersion) return;
      clear();
      console.warn('[CampusInsights] Resumo indisponível:', error);
    }
  }

  window.addEventListener('audit:access-updated', refresh);
  window.addEventListener('audit:local-updated', refresh);
  window.addEventListener('focus', refresh);

  return Object.freeze({ summarize, refresh, clear });
})();

globalThis.CAMPUS_INSIGHTS = CAMPUS_INSIGHTS;
