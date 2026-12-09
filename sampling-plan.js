'use strict';
const CJV_SAMPLE_PLAN = (() => {
  const STATUS = Object.freeze({ DRAFT: 'DRAFT', VALIDATED: 'VALIDATED' });
  // Critério operacional fechado em 09/12/2026:
  // em cada bloco com salas de aula repetitivas, usar a primeira sala cadastrada
  // em ordem numérica. Evita escolha subjetiva durante o campo e é reproduzível.
  const REPRESENTATIVE_SELECTIONS = Object.freeze({
    'bloco-a': 'BLOCO-A-SALA-2',
    'bloco-c': 'BLOCO-C-SALA-12',
    'bloco-d': 'BLOCO-D-SALA-18'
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
    const unresolvedGroups = representativeGroups.filter(group => !group.selected).length;
    const invalidSelections = representativeGroups.filter(group => group.invalidSelection).length;
    const validated = unresolvedGroups === 0 && invalidSelections === 0;
    return Object.freeze({
      status: validated ? STATUS.VALIDATED : STATUS.DRAFT,
      validated,
      rule: 'Demais ambientes identificados + 1 sala de aula representativa por bloco com salas repetitivas; representante = primeira sala cadastrada em ordem numérica.',
      fixed: Object.freeze([...fixed]),
      representativeGroups: Object.freeze(representativeGroups),
      selected: Object.freeze(selected),
      unresolvedGroups,
      invalidSelections,
      pendingIdentification: Object.freeze(environments.filter(item => item.pendingIdentification)),
      excluded: Object.freeze(environments.filter(item => excluded.has(item.environmentId)))
    });
  }
  return Object.freeze({
    STATUS, status: STATUS.VALIDATED,
    rule: 'Demais ambientes identificados + 1 sala de aula representativa por bloco com salas repetitivas; representante = primeira sala cadastrada em ordem numérica.',
    representativeSelections: REPRESENTATIVE_SELECTIONS,
    excludedEnvironmentIds: EXCLUDED_ENVIRONMENT_IDS,
    build
  });
})();
globalThis.CJV_SAMPLE_PLAN = CJV_SAMPLE_PLAN;
