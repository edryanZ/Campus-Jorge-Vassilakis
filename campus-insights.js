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
  let resultVersion = 0;
  let resultSnapshot = null;
  let resultAccess = null;
  const resultNode = id => document.getElementById(id);
  const samplePlan = () => globalThis.CJV_SAMPLE_PLAN?.build?.(AUDIT_DATA.environments || []) || null;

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
    let other = 0, otherRooms = 0, defective = 0, defectiveRooms = 0;
    let ledDenominator = 0;
    let functioning = 0;
    let workingRooms = 0;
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
      if (values.other !== null) { other += values.other; otherRooms++; }
      if (values.defective !== null) { defective += values.defective; defectiveRooms++; }
      if (values.working !== null) {
        workingRooms++;
        functioning += values.working;
        functioningDenominator += values.total;
      }
    }

    return {
      countedRooms, lamps, led, fluorescent, other, defective, functioning,
      ledRooms, fluorescentRooms, otherRooms, defectiveRooms, workingRooms,
      ledDenominator, functioningDenominator,
      ledShare: ledDenominator ? Math.round(led / ledDenominator * 100) : null,
      workingShare: functioningDenominator
        ? Math.round(functioning / functioningDenominator * 100) : null
    };
  }

  // Consolidação separada da prévia: somente a última coleta concluída de cada ambiente.
  // Uma versão concluída inválida não faz o sistema voltar silenciosamente a uma anterior.
  function completedLighting(records = [], environments = []) {
    const registry = new Map(environments.map(env => [env.environmentId, env]));
    const latest = new Map();
    let outsideRegistry = 0;
    for (const record of records) {
      if (record?.status !== 'COMPLETED' || !record.environmentId || !record.completedAt ||
          !Number.isFinite(Date.parse(record.completedAt)) ||
          record.syncState === 'CONFLICT' || record.conflictOf || record.conflictArchived ||
          record.localConcurrentConflict || record.restoreReviewRequired || record.publicOnly) continue;
      if (!registry.has(record.environmentId)) { outsideRegistry++; continue; }
      const previous = latest.get(record.environmentId);
      const time = Date.parse(record.completedAt);
      const previousTime = previous ? Date.parse(previous.completedAt) : -Infinity;
      if (!previous || time > previousTime ||
          (time === previousTime && (Number(record.serverRevision || 0) > Number(previous.serverRevision || 0) ||
           (Number(record.serverRevision || 0) === Number(previous.serverRevision || 0) &&
            String(record.auditId || '') > String(previous.auditId || '')))))
        latest.set(record.environmentId, record);
    }
    const rows = [], blocks = new Map();
    let invalid = 0;
    const validRecords = [];
    for (const [id, record] of latest) {
      const raw = record.data?.lighting || {};
      const value = reading(raw);
      const keys = ['total','led','fluorescent','other','working','defective'];
      const invalidCount = keys.some(key => raw[key] !== undefined && raw[key] !== null &&
        String(raw[key]).trim() !== '' && validCount(raw[key]) === null);
      if (!value || invalidCount ||
          ([value.led,value.fluorescent,value.other].every(n => n !== null) &&
           value.led + value.fluorescent + value.other !== value.total) ||
          (value.working !== null && value.defective !== null &&
           value.working + value.defective !== value.total)) { invalid++; continue; }
      const env = registry.get(id);
      const metrics = summarizeLighting([record]);
      rows.push({ environmentId: id, blockId: env.blockId, blockName: env.blockName,
        name: env.roomNumber ? 'Sala ' + env.roomNumber + ' — ' + env.name : env.name,
        ...value, ledShare: metrics.ledShare, workingShare: metrics.workingShare,
        completedAt: record.completedAt,
        syncState: record.syncState || 'LOCAL_ONLY' });
      if (!blocks.has(env.blockId)) blocks.set(env.blockId, { name: env.blockName, records: [] });
      blocks.get(env.blockId).records.push(record);
      validRecords.push(record);
    }
    const byBlock = [...blocks.entries()].map(([blockId, block]) =>
      ({ blockId, name: block.name, ...summarizeLighting(block.records) }))
      .sort((a,b) => String(a.name).localeCompare(String(b.name), 'pt-BR', { numeric: true }));
    rows.sort((a,b) => (String(a.blockName) + ' ' + String(a.name))
      .localeCompare(String(b.blockName) + ' ' + String(b.name), 'pt-BR', { numeric: true }));
    return { ...summarizeLighting(validRecords), rows, byBlock, invalid, outsideRegistry,
      pendingRooms: validRecords.filter(record => record.syncState !== 'SYNCED').length };
  }

  const percentLabel = value => value == null ? 'Não calculado' : value + '%';
  const countLabel = value => value == null ? '—' : String(value);
  const known = (value, rooms) => rooms ? value : null;

  // CSV compatível com planilhas em português. Células desconhecidas ficam vazias.
  // Textos iniciados por sinais de fórmulas são neutralizados antes da exportação.
  function csvCell(value) {
    if (value == null) return '""';
    let text = String(value);
    if (typeof value === 'string' && /^[\s\uFEFF]*[=+\-@]/.test(text)) text = "'" + text;
    if (typeof value === 'string' && /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
  }

  function lightingCsv(result, source, limited = false, level = 'rooms') {
    const metadata = [source, limited ? 'SIM' : 'NAO', result.invalid, result.outsideRegistry,
      result.pendingRooms, 'Resultados do conjunto avaliado na fonte indicada; sem extrapolação para o campus'];
    const metadataHeaders = ['Fonte','Consulta limitada','Ambientes excluídos por inconsistência',
      'Registros fora do cadastro','Ambientes com sincronização pendente','Limite metodológico'];
    let headings, rows;
    if (level === 'summary') {
      headings = ['Nível','Bloco','Ambientes com contagem','Total de lâmpadas','LED informado',
        'Ambientes com LED informado','Denominador LED','LED (%)','Fluorescentes informadas',
        'Ambientes com fluorescentes informadas','Outras informadas','Ambientes com outras informadas',
        'Funcionando informadas','Ambientes com funcionamento informado','Denominador funcionamento',
        'Funcionando (%)','Defeituosas informadas','Ambientes com defeitos informados'];
      const aggregate = (label, name, r) => [label,name,r.countedRooms,r.lamps,known(r.led,r.ledRooms),
        r.ledRooms,r.ledDenominator,r.ledShare,known(r.fluorescent,r.fluorescentRooms),
        r.fluorescentRooms,known(r.other,r.otherRooms),r.otherRooms,known(r.functioning,r.workingRooms),
        r.workingRooms,r.functioningDenominator,r.workingShare,known(r.defective,r.defectiveRooms),r.defectiveRooms];
      rows = [aggregate('Conjunto','',result), ...result.byBlock.map(r => aggregate('Bloco',r.name,r))];
    } else {
      headings = ['ID ambiente','Bloco','Ambiente','Conclusão (ISO UTC)','Estado de sincronização',
        'Total','LED','Fluorescentes','Outras','Funcionando','Defeituosas','LED (%)','Funcionando (%)'];
      rows = result.rows.map(r => [r.environmentId,r.blockName,r.name,r.completedAt,r.syncState,
        r.total,r.led,r.fluorescent,r.other,r.working,r.defective,r.ledShare,r.workingShare]);
    }
    return '\uFEFF' + [[...headings,...metadataHeaders],...rows.map(row=>[...row,...metadata])]
      .map(row=>row.map(csvCell).join(';')).join('\r\n') + '\r\n';
  }

  function renderTable(container, headers, rows, label) {
    if (!document.createElement || !container?.replaceChildren) return;
    const table = document.createElement('table');
    table.className = 'lighting-results-table';
    const caption = document.createElement('caption');
    caption.textContent = label;
    table.append(caption);
    const head = document.createElement('thead'), header = document.createElement('tr');
    headers.forEach(text => { const th = document.createElement('th'); th.scope = 'col'; th.textContent = text; header.append(th); });
    head.append(header);
    table.append(head);
    const body = document.createElement('tbody');
    rows.forEach(values => {
      const row = document.createElement('tr');
      values.forEach((value, index) => {
        const cell = document.createElement(index === 0 ? 'th' : 'td');
        if (index === 0) cell.scope = 'row';
        cell.textContent = countLabel(value);
        row.append(cell);
      });
      body.append(row);
    });
    table.append(body);
    if (rows.length) container.replaceChildren(table);
  }

  function renderChart(container, result) {
    if (!container) return;
    container.textContent = '';
    if (!document.createElement || !container.replaceChildren || !result.countedRooms) return;
    const groups = [{ name: 'Conjunto avaliado', ...result }, ...result.byBlock];
    for (const item of groups) {
      const group = document.createElement('div');
      group.className = 'lighting-chart-group';
      const heading = document.createElement('strong');
      heading.textContent = item.name;
      group.append(heading);
      for (const [name, value, rooms, denominator] of [
        ['LED',item.ledShare,item.ledRooms,item.ledDenominator],
        ['Funcionando',item.workingShare,item.workingRooms,item.functioningDenominator]
      ]) {
        const row = document.createElement('div');
        row.className = 'lighting-chart-row';
        const label = document.createElement('span');
        label.textContent = name + ': ' + percentLabel(value) + ' (' + rooms + ' ambiente(s); ' + denominator + ' lâmpada(s) na base)';
        row.append(label);
        if (value !== null) {
          const progress = document.createElement('progress');
          progress.max = 100; progress.value = value;
          progress.setAttribute('aria-label', item.name + ' — ' + name + ': ' + percentLabel(value));
          row.append(progress);
        }
        group.append(row);
      }
      container.append(group);
    }
  }

  function setExportEnabled(enabled) {
    for (const id of ['lightingExportRooms','lightingExportSummary']) {
      const button = resultNode(id);
      if (button) button.disabled = !enabled;
    }
  }

  async function exportLighting(level) {
    const snapshot = resultSnapshot;
    const permission = resultAccess;
    if (!snapshot?.result.countedRooms || !permission || !hasPrivateAccess || currentTopic !== 'lighting') return;
    try {
      const user = await AUDIT_REMOTE.sessionUser();
      const access = await AUDIT_REMOTE.getAccess({ forceRefresh: true });
      const confirmedUser = await AUDIT_REMOTE.sessionUser();
      if (snapshot !== resultSnapshot || permission !== resultAccess || !hasPrivateAccess ||
          currentTopic !== 'lighting') return;
      if (!access?.canAudit || user?.id !== permission.userId || confirmedUser?.id !== permission.userId ||
          (permission.admin && !access.admin)) {
        clear();
        return;
      }
      const csv = lightingCsv(snapshot.result, snapshot.source, snapshot.limited, level);
      const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'cjv-iluminacao-' + (level === 'summary' ? 'blocos-e-conjunto' : 'ambientes') +
        '-' + (snapshot.source.startsWith('Servidor ·') ? 'servidor' : 'local') + '-' + new Date().toISOString().slice(0,10) + '.csv';
      document.body.append(anchor);
      try { anchor.click(); } finally {
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch (error) {
      if (snapshot === resultSnapshot && hasPrivateAccess)
        window.alert('Não foi possível confirmar a autorização ou preparar o arquivo. Tente novamente.');
    }
  }


  function sampleProgress(result) {
    const plan = samplePlan();
    if (!plan) return null;
    const completed = new Set((result?.rows || []).map(row => row.environmentId));
    const fixedRows = plan.fixed.map(environment => ({
      environment, role: 'Incluído pelo critério', completed: completed.has(environment.environmentId)
    }));
    const groups = plan.representativeGroups.map(group => ({
      ...group, completed: group.selected ? completed.has(group.selected.environmentId) : false
    }));
    const selectedTotal = plan.selected.length;
    const completedSelected = plan.selected.filter(environment => completed.has(environment.environmentId)).length;
    return {
      plan, fixedRows, groups, selectedTotal, completedSelected,
      pendingSelected: Math.max(0, selectedTotal - completedSelected),
      coverage: plan.validated && selectedTotal ? Math.round(completedSelected / selectedTotal * 100) : null
    };
  }

  function renderSample(result) {
    const status = resultNode('lightingSampleStatus');
    const summary = resultNode('lightingSampleSummary');
    const groupsNode = resultNode('lightingSampleGroups');
    const tableNode = resultNode('lightingSampleTable');
    if (!status || !summary || !groupsNode || !tableNode) return;
    const progress = sampleProgress(result);
    if (!progress) { status.textContent = 'Plano de amostragem indisponível.'; return; }
    const { plan } = progress;
    status.textContent = plan.validated
      ? 'Amostra operacional definida. A cobertura considera somente os ambientes selecionados por este critério.'
      : 'Amostra incompleta: a cobertura percentual permanece bloqueada.';
    summary.textContent =
      'Incluídos pelo critério: ' + plan.fixed.length +
      ' · representantes definidos: ' + plan.representativeGroups.filter(group => group.selected).length +
      '/' + plan.representativeGroups.length +
      ' · ambientes selecionados até agora: ' + progress.selectedTotal +
      ' · avaliados entre os selecionados: ' + progress.completedSelected +
      ' · pendentes entre os selecionados: ' + progress.pendingSelected +
      (progress.coverage === null ? ' · cobertura: não calculada' : ' · cobertura da amostra: ' + progress.coverage + '%') +
      ' · cadastros com identificação pendente: ' + plan.pendingIdentification.length + '.';
    groupsNode.textContent = progress.groups.map(group => {
      const candidates = group.candidates.map(item =>
        (item.roomNumber ? 'Sala ' + item.roomNumber + ' — ' : '') + item.name).join(', ');
      return group.blockName + ': ' + (group.selected
        ? 'representante definido: ' + (group.selected.roomNumber ? 'Sala ' + group.selected.roomNumber + ' — ' : '') +
          group.selected.name + (group.completed ? ' · avaliado' : ' · pendente')
        : 'representante não definido; candidatos: ' + candidates);
    }).join('\n') || 'Nenhum grupo de salas repetitivas identificado.';
    renderTable(tableNode, ['Ambiente','Papel na amostra','Situação'],
      progress.fixedRows.map(row => [
        row.environment.blockName + ' / ' +
          (row.environment.roomNumber ? 'Sala ' + row.environment.roomNumber + ' — ' : '') + row.environment.name,
        row.role, row.completed ? 'Avaliado' : 'Pendente'
      ]), 'Ambientes incluídos pelo critério');
  }

  function renderCompleted(records, source, limited = false) {
    const status = resultNode('lightingResultsStatus');
    const general = resultNode('lightingResultsGeneral');
    const blocks = resultNode('lightingResultsBlocks');
    const rooms = resultNode('lightingResultsRooms');
    if (!status || !general || !blocks || !rooms) return;
    const result = completedLighting(records, AUDIT_DATA.environments || []);
    resultSnapshot = { result, source, limited };
    setExportEnabled(Boolean(result.countedRooms));
    const percent = percentLabel;
    status.textContent = source + (limited ? ' · Consulta limitada a 1.000 registros; resultado parcial.' : '') +
      ' · ' + result.pendingRooms + ' ambiente(s) sem confirmação de sincronização' +
      ' · ' + result.invalid + ' ambiente(s) excluído(s) por contagem ausente ou incoerente' +
      ' · ' + result.outsideRegistry + ' registro(s) fora do cadastro atual.';
    const line = item => item.countedRooms + ' ambiente(s) · ' + item.lamps + ' lâmpada(s) · LED: ' +
      percent(item.ledShare) + ' (' + item.ledRooms + ' ambiente(s) com LED informado) · Funcionando: ' +
      percent(item.workingShare) + ' (' + item.workingRooms + ' ambiente(s) com funcionamento informado)';
    general.textContent = result.countedRooms ? line(result) : 'Nenhuma coleta concluída com contagem válida nesta fonte.';
    blocks.textContent = result.byBlock.map(block => block.name + ': ' + line(block)).join('\n') || 'Sem resultados por bloco.';
    rooms.textContent = result.rows.map(room => room.blockName + ' / ' + room.name + ': ' +
      room.total + ' lâmpada(s) · LED: ' + percent(room.ledShare) + ' · Funcionando: ' + percent(room.workingShare) +
      (room.syncState === 'SYNCED' ? '' : ' · não sincronizada')).join('\n') || 'Sem resultados por ambiente.';
    renderChart(resultNode('lightingResultsChart'), result);
    renderSample(result);
    renderTable(blocks, ['Bloco','Ambientes','Lâmpadas','LED (informadas)','LED (%)','Funcionando (%)'],
      result.byBlock.map(b => [b.name,b.countedRooms,b.lamps,known(b.led,b.ledRooms),percent(b.ledShare),percent(b.workingShare)]), 'Resultados por bloco');
    renderTable(rooms, ['Ambiente','Total','LED','Fluorescentes','Outras','Funcionando','Defeituosas','Sincronização'],
      result.rows.map(r => [r.blockName + ' / ' + r.name,r.total,r.led,r.fluorescent,r.other,r.working,r.defective,
        r.syncState === 'SYNCED' ? 'Confirmada' : 'Pendente']), 'Contagens por ambiente');
  }

  function resetCompleted() {
    ++resultVersion;
    resultSnapshot = null;
    resultAccess = null;
    setExportEnabled(false);
    const panel = resultNode('lightingCompletedResults');
    if (panel) { panel.hidden = true; panel.open = false; }
    for (const id of ['lightingResultsStatus','lightingResultsGeneral','lightingResultsChart','lightingResultsBlocks','lightingResultsRooms','lightingSampleStatus','lightingSampleSummary','lightingSampleGroups','lightingSampleTable']) {
      const node = resultNode(id); if (node) node.textContent = '';
    }
    const button = resultNode('lightingResultsRemote');
    if (button) button.disabled = false;
  }

  async function loadCompletedFromServer() {
    const version = ++resultVersion;
    const button = resultNode('lightingResultsRemote');
    if (!hasPrivateAccess || !button) return;
    button.disabled = true;
    resultSnapshot = null;
    setExportEnabled(false);
    resultNode('lightingResultsStatus').textContent = 'Consultando registros concluídos e sincronizados...';
    try {
      const result = await AUDIT_REMOTE.listCompletedLighting();
      if (version !== resultVersion || !hasPrivateAccess) return;
      renderCompleted(result.items, 'Servidor · registros concluídos e sincronizados da conta autorizada', result.limited);
    } catch (error) {
      if (version !== resultVersion || !hasPrivateAccess) return;
      renderCompleted(authorizedRecords, 'Servidor indisponível; exibindo somente registros locais concluídos');
    } finally {
      if (version === resultVersion) button.disabled = false;
    }
  }

  function showTopic(topic) {
    if (!topics[topic]) return;
    currentTopic = topic;
    display.title.textContent = topics[topic].title;
    display.description.textContent = topics[topic].description;
    display.metrics.hidden = topic !== 'lighting';
    display.rationale.hidden = topic !== 'lighting';
    const results = resultNode('lightingCompletedResults');
    if (results) results.hidden = topic !== 'lighting' || !hasPrivateAccess;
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
    resetCompleted();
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
      resultAccess = { userId: user.id, admin: Boolean(access.admin) };
      const results = resultNode('lightingCompletedResults');
      if (results) results.hidden = currentTopic !== 'lighting';
      renderCompleted(authorizedRecords, 'Registros locais concluídos da conta autorizada');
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
      const completedLocal = completedLighting(authorizedRecords, AUDIT_DATA.environments || []);
      const sample = sampleProgress(completedLocal);
      display.coverage.textContent = sample?.coverage === null || sample?.coverage === undefined
        ? 'Não calculada'
        : sample.coverage + '% · ' + sample.completedSelected + '/' + sample.selectedTotal + ' ambiente(s)';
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
  resultNode('lightingResultsRemote')?.addEventListener?.('click', loadCompletedFromServer);
  resultNode('lightingExportRooms')?.addEventListener?.('click', () => exportLighting('rooms'));
  resultNode('lightingExportSummary')?.addEventListener?.('click', () => exportLighting('summary'));
  window.addEventListener('audit:access-updated', refresh);
  window.addEventListener('audit:local-updated', refresh);
  window.addEventListener('focus', refresh);

  return Object.freeze({ summarize, summarizeLighting, completedLighting, lightingCsv, sampleProgress, refresh, clear, showTopic, reading });
})();

globalThis.CAMPUS_INSIGHTS = CAMPUS_INSIGHTS;
