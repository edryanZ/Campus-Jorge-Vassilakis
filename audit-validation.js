'use strict';
// Validação da coleta sem alterar respostas, inventar medições ou criar índices.
// Valores em branco são "não informados", nunca automaticamente zero.
const AUDIT_VALIDATION = (() => {
  const requiredSteps = Object.freeze([
    'lighting', 'airConditioning', 'equipment', 'waterWaste',
    'conditions', 'infrastructure', 'nonConformities'
  ]);
  const lightingRequiredSteps = Object.freeze(['lighting']);
  const isLighting = record => record?.collectionScope === 'lighting';
  const requiredStepsFor = record => isLighting(record) ? lightingRequiredSteps : requiredSteps;
  const labels = Object.freeze({
    identification: 'Identificação', lighting: 'Iluminação',
    airConditioning: 'Climatização', equipment: 'Equipamentos',
    waterWaste: 'Água e resíduos', conditions: 'Condições ambientais',
    infrastructure: 'Infraestrutura', nonConformities: 'Não conformidades',
    review: 'Revisão e conclusão'
  });
  const counts = Object.freeze({
    identification: ['capacity'],
    lighting: ['total','led','fluorescent','other','working','defective','damagedFixtures'],
    airConditioning: ['units'],
    equipment: ['computadores','monitores','impressoras','projetores','tvs','ventiladores','bebedouros']
  });
  const measurements = Object.freeze({
    equipment: ['installedPower','estimatedConsumption'],
    conditions: ['temperature','noiseDb','lux']
  });
  const fieldLabels = Object.freeze({
    capacity:'Capacidade do ambiente',total:'Total de lâmpadas',
    led:'Lâmpadas LED',fluorescent:'Lâmpadas fluorescentes',
    other:'Outras lâmpadas',working:'Lâmpadas funcionando',
    defective:'Lâmpadas defeituosas',damagedFixtures:'Luminárias danificadas',
    units:'Unidades de ar-condicionado',computadores:'Computadores',
    monitores:'Monitores',impressoras:'Impressoras',projetores:'Projetores',
    tvs:'Televisores',ventiladores:'Ventiladores',bebedouros:'Bebedouros',
    installedPower:'Potência instalada estimada (W)',
    estimatedConsumption:'Consumo energético estimado (kWh/mês)',
    temperature:'Temperatura (°C)',noiseDb:'Ruído medido (dB)',
    lux:'Iluminância medida (lux)'
  });
  const hasValue = value => value !== null && value !== undefined &&
    String(value).trim() !== '';
  function meaningful(value) {
    if (value == null || value === '') return false;
    if (Array.isArray(value)) return value.some(meaningful);
    if (typeof value === 'object') return Object.values(value).some(meaningful);
    return String(value).trim().length > 0;
  }
  function validLocalDate(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    if (!match) return false;
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
    const date = new Date(Date.UTC(year, month - 1, day));
    return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month &&
      date.getUTCDate() === day;
  }
  const err = (step, message, field = null) => ({ step, message, field });
  // Quantidades são INTEIRAS e não podem ser negativas. Não aceitar
  // Infinity, notação exponencial ou uma cadeia que Number() interpreta como 0.
  function countValue(value) {
    if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : null;
    const text = String(value).trim();
    return /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;
  }
  function numericValue(value) {
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    const text = String(value).trim().replace(',', '.');
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
    const number = Number(text);
    return Number.isFinite(number) ? number : null;
  }
  function sectionErrors(step, data = {}) {
    const issues = [];
    if (!data || typeof data !== 'object' || Array.isArray(data)) return issues;
    for (const field of counts[step] || []) {
      const raw = data[field];
      if (!hasValue(raw)) continue;
      if (countValue(raw) === null)
        issues.push(err(step, (fieldLabels[field] || field) +
          ': informe uma quantidade inteira, não negativa e válida.', field));
    }
    for (const field of measurements[step] || []) {
      const raw = data[field];
      if (!hasValue(raw)) continue;
      const number = numericValue(raw);
      if (number === null || (field !== 'temperature' && number < 0)) {
        issues.push(err(step, (fieldLabels[field] || field) +
          ': informe um número válido' + (field !== 'temperature' ? ' e não negativo.' : '.'), field));
      } else if (field === 'temperature' && (number < -50 || number > 70)) {
        // Faixa conservadora para detectar erros de digitação; não é
        // um padrão de conforto nem uma nota de sustentabilidade.
        issues.push(err(step, 'Temperatura: valor fora da faixa de conferência (-50 a 70 °C). Verifique a medição e a unidade.', field));
      } else if (field === 'noiseDb' && number > 200) {
        issues.push(err(step, 'Ruído medido: acima de 200 dB. Confira a unidade e o instrumento.', field));
      } else if (field === 'lux' && number > 200000) {
        issues.push(err(step, 'Iluminância: acima de 200.000 lux. Confira a unidade e o instrumento.', field));
      }
    }
    if (step === 'lighting') {
      const total = hasValue(data.total) ? countValue(data.total) : null;
      const lamps = ['led','fluorescent','other'];
      const present = lamps.filter(field => hasValue(data[field]));
      const values = present.map(field => countValue(data[field]));
      if (total !== null && values.every(value => value !== null)) {
        const sum = values.reduce((n,v) => n + v,0);
        if (sum > total)
          issues.push(err(step, 'Iluminação: LED + fluorescentes + outras ultrapassam o total informado.', 'total'));
        else if (present.length === lamps.length && sum !== total)
          issues.push(err(step, 'Iluminação: a soma dos três tipos deve corresponder ao total de lâmpadas.', 'total'));
      }
      const functioning = ['working','defective'];
      if (total !== null) {
        for (const field of functioning) {
          const value = hasValue(data[field]) ? countValue(data[field]) : null;
          if (value !== null && value > total)
            issues.push(err(step, (fieldLabels[field] || field) + ': não pode superar o total de lâmpadas.', field));
        }
        const working = hasValue(data.working) ? countValue(data.working) : null;
        const defective = hasValue(data.defective) ? countValue(data.defective) : null;
        if (working !== null && defective !== null && working + defective > total)
          issues.push(err(step, 'Iluminação: funcionando + defeituosas ultrapassam o total de lâmpadas.', 'working'));
      }
    }
    if (step === 'airConditioning') {
      const units = hasValue(data.units) ? countValue(data.units) : null;
      if (data.hasAC === 'Não' && units !== null && units > 0)
        issues.push(err(step, 'Climatização: marcou “Não” para ar-condicionado, mas informou unidades instaladas.', 'hasAC'));
      if (data.hasAC === 'Sim' && units === 0)
        issues.push(err(step, 'Climatização: marcou “Sim” para ar-condicionado, mas informou zero unidades.', 'units'));
    }
    if (step === 'equipment' &&
        ['installedPower','estimatedConsumption'].some(field =>
          hasValue(data[field]) && numericValue(data[field]) !== null) &&
        !String(data.calculationBasis || '').trim())
      issues.push(err(step, 'Equipamentos: informe a fonte e a memória do cálculo das estimativas de potência/consumo.', 'calculationBasis'));
    if (step === 'conditions' &&
        ['temperature','noiseDb','lux'].some(field => hasValue(data[field]))) {
      if (!String(data.source || '').trim())
        issues.push(err(step, 'Condições ambientais: informe a fonte das medições ou estimativas.', 'source'));
      else if (!['OBSERVED','MEASURED','REPORTED','DOCUMENT','ESTIMATED'].includes(String(data.source)))
        issues.push(err(step, 'Condições ambientais: escolha uma fonte válida para as medições ou estimativas.', 'source'));
    }
    return issues;
  }
  const unevaluatedValues = new Set(['N/A', 'Não avaliado', 'Não informado']);

  function hasSubstantiveObservation(values) {
    return Object.entries(values).some(([name, value]) =>
      name !== 'notes' &&
      meaningful(value) &&
      !unevaluatedValues.has(String(value).trim())
    );
  }

  function review(record) {
    const data = record?.data || {};
    const errors = [];
    if (!String(data.identification?.inspector || '').trim())
      errors.push(err('identification','Informe o(a) auditor(a) responsável.','inspector'));
    if (!validLocalDate(data.identification?.date))
      errors.push(err('identification','Informe uma data válida para a coleta.','date'));
    for (const step of ['identification', ...requiredStepsFor(record)]) {
      errors.push(...sectionErrors(step,data[step]));
      if (step === 'identification') continue;
      if (record?.reviewedSteps?.[step] !== true)
        errors.push(err(step,'Confirme a revisão da etapa: ' + labels[step] + '.'));
      else if (step !== 'nonConformities' && !meaningful(data[step]))
        errors.push(err(step,labels[step] + ': registre ao menos um dado ou explique em Observações por que não foi avaliado.'));
      else if (step !== 'nonConformities') {
        const values = data[step] || {};
        if (!hasSubstantiveObservation(values) && !String(values.notes || '').trim())
          errors.push(err(step,labels[step] + ': descreva nas Observações por que a etapa não foi avaliada.','notes'));
      }
    }
    if (isLighting(record)) {
      const lighting = data.lighting || {};
      const total = hasValue(lighting.total) ? countValue(lighting.total) : null;
      if (total === null)
        errors.push(err('lighting', 'Informe o total de lâmpadas efetivamente contado (zero apenas se conferido).', 'total'));
      const missing = ['led', 'fluorescent', 'other', 'working', 'defective']
        .filter(field => !hasValue(lighting[field]));
      if (missing.length && !String(lighting.notes || '').trim())
        errors.push(err('lighting', 'Explique em Observações quais contagens não puderam ser verificadas.', 'notes'));
      const working = hasValue(lighting.working) ? countValue(lighting.working) : null;
      const defective = hasValue(lighting.defective) ? countValue(lighting.defective) : null;
      if (total !== null && working !== null && defective !== null && working + defective !== total)
        errors.push(err('lighting', 'Funcionando e defeituosas devem somar o total; deixe em branco o que não foi possível verificar.', 'working'));
    }
    const items = record?.nonConformities || [];
    if (!Array.isArray(items))
      errors.push(err('nonConformities','Lista de não conformidades inválida.'));
    else for (const item of items) {
      if (!item || typeof item !== 'object' ||
          !String(item.description || '').trim())
        errors.push(err('nonConformities','Toda não conformidade registrada precisa de descrição.'));
      if (item?.suggestedDeadline && !validLocalDate(item.suggestedDeadline))
        errors.push(err('nonConformities','Prazo sugerido de não conformidade inválido.','suggestedDeadline'));
    }
    if (record?.correctionOfAuditId) {
      const reason = String(record.correctionReason || '').trim();
      if (record.correctionOfAuditId === record.auditId ||
          !/^[A-Za-z0-9._:-]{1,160}$/.test(String(record.correctionOfAuditId)) ||
          reason.length < 12 || reason.length > 500)
        errors.push(err('review',
          'Retificação: confirme o ID da auditoria anterior e justifique a correção com 12 a 500 caracteres.',
          'correctionReason'));
    }
    if (!isLighting(record) && !String(data.review?.conclusion || '').trim())
      errors.push(err('review','Informe uma conclusão geral antes de finalizar.','conclusion'));
    return { valid: errors.length === 0, errors, firstStep: errors[0]?.step || null };
  }
  return Object.freeze({
    requiredSteps,requiredStepsFor,isLighting,labels,review,meaningful,sectionErrors,validLocalDate
  });
})();
globalThis.AUDIT_VALIDATION = AUDIT_VALIDATION;