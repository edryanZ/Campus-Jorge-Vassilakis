'use strict';

const AUDIT_SYNC_CORE = (() => {
  const pendingStates = new Set(['LOCAL_ONLY', 'PENDING', 'UPLOADING']);

  function evidenceSummary(items = []) {
    const summary = { total: items.length, synced: 0, pending: 0, errors: 0 };
    items.forEach(item => {
      if (item.syncState === 'SYNCED' && item.remoteVerifiedAt) summary.synced += 1;
      else if (item.syncState === 'ERROR') summary.errors += 1;
      else summary.pending += 1;
    });
    return summary;
  }

  function aggregateState(dataConfirmed, items = []) {
    const summary = evidenceSummary(items);
    if (summary.errors) return 'ERROR';
    if (!dataConfirmed || summary.pending || summary.synced !== summary.total) return 'PENDING';
    return 'SYNCED';
  }

  // Allowlist: nenhum texto livre, identificação pessoal ou dado administrativo é publicado.
  function publicPayload(audit = {}) {
    const data = audit.data || {};
    const pick = (source, keys) => Object.fromEntries(keys
      .filter(key => source?.[key] !== undefined && source[key] !== '')
      .map(key => [key, source[key]]));
    return {
      schemaVersion: 2,
      ...(audit.collectionScope === 'lighting' ? { collectionScope: 'lighting' } : {}),
      auditId: audit.auditId,
      environmentId: audit.environmentId,
      status: audit.status,
      completedAt: audit.completedAt || null,
      data: {
        lighting: pick(data.lighting, ['total', 'led', 'fluorescent', 'other', 'working', 'defective', 'damagedFixtures', 'naturalLight']),
        airConditioning: pick(data.airConditioning, ['hasAC', 'units']),
        equipment: pick(data.equipment, ['computadores', 'monitores', 'impressoras', 'projetores', 'tvs', 'ventiladores', 'bebedouros', 'installedPower', 'estimatedConsumption']),
        waterWaste: pick(data.waterWaste, ['hasHydraulics', 'separation']),
        conditions: pick(data.conditions, ['naturalLight', 'ventilation', 'thermalComfort', 'noise', 'temperature', 'noiseDb', 'lux', 'source']),
        infrastructure: pick(data.infrastructure, ['paredes', 'teto', 'piso', 'portas', 'janelas', 'mobiliario', 'conservacao_geral'])
      },
      summary: { nonConformityCount: Array.isArray(audit.nonConformities) ? audit.nonConformities.length : 0 }
    };
  }

  function storagePath(userId, auditId, evidenceId, sha256, mimeType = '') {
    const ext = ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic' })[mimeType] || 'bin';
    return `${userId}/${auditId}/${evidenceId}/${sha256}.${ext}`;
  }

  function isRecoveryAudit(audit = {}) {
    return Boolean(audit.conflictOf) || /^AUDIT-RECOVERY-/i.test(String(audit.auditId || ''));
  }

  function isActiveAudit(audit = {}) {
    return ['DRAFT', 'IN_PROGRESS'].includes(audit.status) && !audit.conflictArchived && !isRecoveryAudit(audit);
  }

  function ownerKey(audit = {}) {
    return audit.ownerId || audit.localOwnerKey || null;
  }

  function activeKey(owner, environmentId) {
    return owner && environmentId ? `${owner}::${environmentId}` : null;
  }

  function isActiveUniqueViolation(error = {}) {
    const details = `${error.code || ''} ${error.message || ''} ${error.details || ''} ${error.hint || ''}`;
    return String(error.code) === '23505' && /audits_one_active_per_(owner_environment|environment_v162)_idx/i.test(details);
  }

  function conflictId(local = {}, remote = {}, reason = 'REVISION') {
    const source = local.auditId || remote.auditId || 'UNKNOWN';
    const localRevision = Number(local.serverRevision || 0);
    const remoteRevision = Number(remote.serverRevision || 0);
    const mutation = local.mutationId || 'NO-MUTATION';
    return `CONFLICT-${reason}-${source}-${localRevision}-${remoteRevision}-${mutation}`;
  }

  // Zero e false são respostas válidas; somente valores ausentes ficam de fora.
  function hasAnswer(value) {
    if (value === undefined || value === null || value === '') return false;
    if (typeof value === 'string') return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'object') return Object.keys(value).length > 0;
    return true;
  }

  function isAutomaticIdentificationField(section, field) {
    return section === 'identification' && (field === 'date' || field === 'startTime');
  }

  function hasCollectedAnswers(record = {}) {
    if ((record.nonConformities || []).length || (record.evidenceIds || []).length) return true;
    if (Object.values(record.reviewedSteps || {}).some(value => value === true)) return true;

    return Object.entries(record.data || {}).some(([section, fields]) =>
      fields && typeof fields === 'object' &&
      Object.entries(fields).some(([field, value]) =>
        !isAutomaticIdentificationField(section, field) && hasAnswer(value)
      )
    );
  }

  // Se a resposta local não existir no servidor, preservar as duas versões.
  function hasMissingCollectedAnswers(local = {}, remote = {}) {
    // O escopo define a navegação e a validação; não pode mudar em um mesmo registro.
    if ((local.collectionScope || null) !== (remote.collectionScope || null)) return true;
    for (const [section, fields] of Object.entries(local.data || {})) {
      if (!fields || typeof fields !== 'object') continue;
      for (const [field, value] of Object.entries(fields)) {
        if (isAutomaticIdentificationField(section, field)) continue;
        if (hasAnswer(value) && !hasAnswer(remote.data?.[section]?.[field])) return true;
      }
    }
    if (Object.entries(local.reviewedSteps || {}).some(([step, reviewed]) =>
      reviewed === true && remote.reviewedSteps?.[step] !== true)) return true;
    if ((local.evidenceIds || []).some(id => !Array.isArray(remote.evidenceIds) ||
      !remote.evidenceIds.includes(id))) return true;
    if ((local.nonConformities || []).some(item =>
      !Array.isArray(remote.nonConformities) ||
      !remote.nonConformities.some(other =>
        (item?.nonConformityId && other?.nonConformityId === item.nonConformityId) ||
        JSON.stringify(other) === JSON.stringify(item)))) return true;
    return false;
  }

  return Object.freeze({
    hasCollectedAnswers, hasMissingCollectedAnswers, aggregateState, evidenceSummary, publicPayload, storagePath, pendingStates,
    isRecoveryAudit, isActiveAudit, ownerKey, activeKey, isActiveUniqueViolation, conflictId
  });
})();

globalThis.AUDIT_SYNC_CORE = AUDIT_SYNC_CORE;
