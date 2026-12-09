'use strict';
const CJV_SAMPLE_PLAN = (() => {
  const STATUS = Object.freeze({ DRAFT: 'DRAFT', VALIDATED: 'VALIDATED' });
  const REPRESENTATIVE_SELECTIONS = Object.freeze({
    'bloco-a': null,
    'bloco-c': null,
    'bloco-d': null
  });
  const EXCLUDED_ENVIRONMENT_IDS = Object.freeze([]);
  const isRepeatedClassroom = environment =>
    environment?.type === 'salas' &&
    String(environment.name || '').trim().toLowerCase() === 'sala de aula';

  function build(environments = []) {
    const excluded = new Set(EXCLUDED_ENVIRONMENT_IDS);
    const eligible = environments.filter(environment =>
      environment?.auditEnabled !== false &&
      !environment?.pendingIdentification &&
      !excluded.has(environment.environmentId)
    );
    const repeatedByBlock = new Map(), fixed = [];
    for (const environment of eligible) {
      if (isRepeatedClassroom(environment)) {
        if (!repeatedByBlock.has(environment.blockId)) repeatedByBlock.set(environment.blockId, []);
        repeatedByBlock.get(environment.blockId).push(environment);
      } else fixed.push(environment);
    }
    const representativeGroups = [...repeatedByBlock.entries()].map(([blockId, candidates]) => {
      const configuredId = REPRESENTATIVE_SELECTIONS[blockId] || null;
      const selected = configuredId ? candidates.find(item => item.environmentId === configuredId) || null : null;
      return Object.freeze({
        blockId, blockName: candidates[0]?.blockName || blockId,
        candidates: Object.freeze([...candidates]), selected,
        invalidSelection: Boolean(configuredId && !selected)
      });
    }).sort((a,b) => String(a.blockName).localeCompare(String(b.blockName), 'pt-BR', {numeric:true}));
    const selected = [...fixed, ...representativeGroups.map(group => group.selected).filter(Boolean)];
    return Object.freeze({
      status: STATUS.DRAFT,
      validated: false,
      rule: 'Demais ambientes identificados + 1 sala de aula representativa por bloco com salas repetitivas.',
      fixed: Object.freeze([...fixed]),
      representativeGroups: Object.freeze(representativeGroups),
      selected: Object.freeze(selected),
      unresolvedGroups: representativeGroups.filter(group => !group.selected).length,
      invalidSelections: representativeGroups.filter(group => group.invalidSelection).length,
      pendingIdentification: Object.freeze(environments.filter(item => item.pendingIdentification)),
      excluded: Object.freeze(environments.filter(item => excluded.has(item.environmentId)))
    });
  }
  return Object.freeze({
    STATUS, status: STATUS.DRAFT,
    rule: 'Demais ambientes identificados + 1 sala de aula representativa por bloco com salas repetitivas.',
    representativeSelections: REPRESENTATIVE_SELECTIONS,
    excludedEnvironmentIds: EXCLUDED_ENVIRONMENT_IDS,
    build
  });
})();
globalThis.CJV_SAMPLE_PLAN = CJV_SAMPLE_PLAN;
