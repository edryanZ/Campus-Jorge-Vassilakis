'use strict';

const AUDIT_STORAGE = (() => {
  const DB_NAME = 'campus-jorge-vassilakis-auditorias';
  const DB_VERSION = 3;
  const STORES = Object.freeze({ AUDITS: 'audits', EVIDENCE: 'evidence', META: 'meta', CONFLICTS: 'conflicts' });
  const UNSENT_STATES = new Set(['LOCAL_ONLY', 'PENDING', 'ERROR', 'CONFLICT']);
  let databasePromise;

  function openDatabase() {
    if (databasePromise) return databasePromise;
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        const tx = request.transaction;
        let audits;
        if (!db.objectStoreNames.contains(STORES.AUDITS)) {
          audits = db.createObjectStore(STORES.AUDITS, { keyPath: 'auditId' });
          audits.createIndex('environmentId', 'environmentId');
          audits.createIndex('status', 'status');
        } else audits = tx.objectStore(STORES.AUDITS);
        if (!audits.indexNames.contains('syncState')) audits.createIndex('syncState', 'syncState');
        if (!audits.indexNames.contains('ownerId')) audits.createIndex('ownerId', 'ownerId');

        let evidence;
        if (!db.objectStoreNames.contains(STORES.EVIDENCE)) {
          evidence = db.createObjectStore(STORES.EVIDENCE, { keyPath: 'evidenceId' });
          evidence.createIndex('auditId', 'auditId');
        } else evidence = tx.objectStore(STORES.EVIDENCE);
        if (!evidence.indexNames.contains('syncState')) evidence.createIndex('syncState', 'syncState');
        if (!db.objectStoreNames.contains(STORES.META)) db.createObjectStore(STORES.META, { keyPath: 'key' });
        if (!db.objectStoreNames.contains(STORES.CONFLICTS)) {
          const conflicts = db.createObjectStore(STORES.CONFLICTS, { keyPath: 'conflictId' });
          conflicts.createIndex('sourceAuditId', 'sourceAuditId');
          conflicts.createIndex('environmentId', 'environmentId');
          conflicts.createIndex('ownerId', 'ownerId');
          conflicts.createIndex('resolutionState', 'resolutionState');
        }
        // Upgrade estritamente aditivo: nenhum registro v14 e nenhum Blob e regravado ou removido.
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          databasePromise = null; // Permite reabrir após uma atualização em outra aba.
        };
        resolve(db);
      };
      request.onerror = () => {
        databasePromise = null; // Não manter uma falha permanente na sessão.
        reject(request.error);
      };
      request.onblocked = () => {
        databasePromise = null;
        reject(new Error('A atualização do banco local foi bloqueada por outra aba aberta.'));
      };
    });
    return databasePromise;
  }

  async function requestResult(storeName, mode, operation) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const request = operation(tx.objectStore(storeName));
      // Para escritas, sucesso do request não significa transação concluída:
      // só confirmar o salvamento após o commit do IndexedDB.
      let result;
      request.onsuccess = () => {
        result = request.result;
        if (mode === 'readonly') resolve(result);
      };
      request.onerror = () => reject(request.error);
      if (mode !== 'readonly') tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('Transação local cancelada.'));
    });
  }

  function normalizeAudit(record) {
    const audit = structuredClone(record);
    audit.syncState ||= 'LOCAL_ONLY';
    audit.syncError ||= null;
    audit.serverRevision ||= 0;
    audit.lastSyncedAt ||= null;
    audit.mutationId ||= null;
    return audit;
  }

  const getAudit = auditId => requestResult(STORES.AUDITS, 'readonly', store => store.get(auditId));
  const listAudits = () => requestResult(STORES.AUDITS, 'readonly', store => store.getAll());

  async function saveAudit(record, options = {}) {
    const audit = normalizeAudit(record);
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      // A comparação da revisão local e a gravação das cópias em conflito
      // ocorrem numa única transação: duas abas jamais podem se sobrescrever.
      const tx = db.transaction([STORES.AUDITS, STORES.CONFLICTS], 'readwrite');
      const store = tx.objectStore(STORES.AUDITS);
      const existingRequest = store.get(audit.auditId);
      let failure = null;
      const expectedSpecified = Object.prototype.hasOwnProperty.call(options, 'expectedMutationId');
      existingRequest.onerror = () => { failure = existingRequest.error; tx.abort(); };
      existingRequest.onsuccess = () => {
        const existing = existingRequest.result;
        const expectedMutation = options.expectedMutationId ?? null;
        const actualMutation = existing?.mutationId ?? null;
        const outdated = expectedSpecified && actualMutation !== expectedMutation;
        const unresolved = Boolean(existing?.localConcurrentConflict);
        if (!options.allowRemoteMerge && (outdated || unresolved)) {
          // Nunca regravar a coleta da outra aba. Guardar também a tentativa
          // conflitante para comparação posterior, com IDs e respostas intactos.
          const conflictId = 'CONFLICT-LOCAL_CONCURRENT_EDIT-' + audit.auditId + '-' +
            (crypto.randomUUID?.() || (Date.now() + '-' + Math.random().toString(36).slice(2)));
          failure = Object.assign(new Error(
            'Outra aba alterou esta auditoria. As duas versões foram preservadas no Centro de Auditorias; confira o conflito antes de continuar.'
          ), { code: 'LOCAL_CONCURRENT_EDIT', conflictId });
          const conflict = {
            conflictId, sourceAuditId: audit.auditId,
            environmentId: audit.environmentId,
            ownerId: audit.ownerId || existing?.ownerId || null,
            reason: 'LOCAL_CONCURRENT_EDIT', resolutionState: 'UNRESOLVED',
            createdAt: new Date().toISOString(),
            localSnapshot: existing ? structuredClone(existing) : null,
            remoteSnapshot: structuredClone(audit), evidenceManifest: []
          };
          const request = tx.objectStore(STORES.CONFLICTS).add(conflict);
          request.onerror = () => { failure = request.error; tx.abort(); };
          if (existing) {
            const flagged = store.put({
              ...existing, syncState: 'CONFLICT', localConcurrentConflict: true,
              syncError: 'Alterações em duas abas; versões preservadas para revisão.'
            });
            flagged.onerror = () => { failure = flagged.error; tx.abort(); };
          }
          return;
        }
        // A revisão confirmada pelo servidor nunca pode diminuir por causa
        // de um formulário local aberto antes da sincronização.
        if (existing && !options.allowRemoteMerge)
          audit.serverRevision = Math.max(Number(audit.serverRevision || 0), Number(existing.serverRevision || 0));
        if (existing?.status === AUDIT_DATA.STATUS.COMPLETED && audit.status !== AUDIT_DATA.STATUS.COMPLETED && !options.allowRemoteMerge) {
          failure = new Error('Uma auditoria concluída não pode voltar para rascunho.'); tx.abort(); return;
        }
        if (existing?.status === AUDIT_DATA.STATUS.COMPLETED && existing.updatedAt !== audit.updatedAt && !options.allowRemoteMerge) {
          failure = new Error('Auditorias concluídas são imutáveis. Crie uma nova auditoria.'); tx.abort(); return;
        }
        const allRequest = options.enforceActiveUniqueness && AUDIT_SYNC_CORE.isActiveAudit(audit) ? store.getAll() : null;
        const put = () => { const request = store.put(audit); request.onerror = () => { failure = request.error; tx.abort(); }; };
        if (!allRequest) { put(); return; }
        allRequest.onerror = () => { failure = allRequest.error; tx.abort(); };
        allRequest.onsuccess = () => {
          const duplicate = (allRequest.result || []).find(item => item.auditId !== audit.auditId &&
            AUDIT_SYNC_CORE.isActiveAudit(item) && item.environmentId === audit.environmentId &&
            AUDIT_SYNC_CORE.ownerKey(item) === AUDIT_SYNC_CORE.ownerKey(audit));
          if (duplicate) {
            failure = Object.assign(new Error('Já existe uma auditoria local ativa para este usuário e ambiente.'), {
              code: 'LOCAL_ACTIVE_CONFLICT', existingAuditId: duplicate.auditId
            });
            tx.abort(); return;
          }
          put();
        };
      };
      tx.oncomplete = () => {
        // A transação que preservou o conflito foi concluída corretamente,
        // mas NÃO equivale a salvar a tentativa como auditoria principal.
        if (failure?.code === 'LOCAL_CONCURRENT_EDIT') reject(failure);
        else resolve(audit);
      };
      tx.onabort = () => reject(failure || tx.error || new Error('Transação local cancelada.'));
      tx.onerror = () => {};
    });
  }

  // Fotografia e ID no manifesto da auditoria: uma única transação.
  // Uma queda de energia, falha de cota ou corrida entre abas não pode
  // criar uma foto sem vínculo ou um vínculo sem seus bytes.
  async function saveEvidenceWithAudit(record, evidence, options = {}) {
    const audit = normalizeAudit(record);
    const photo = structuredClone(evidence);
    if (!audit.auditId || !photo.evidenceId || photo.auditId !== audit.auditId ||
        !(photo.blob instanceof Blob) || !photo.blob.size ||
        !Array.isArray(audit.evidenceIds) ||
        audit.evidenceIds.filter(id => id === photo.evidenceId).length !== 1)
      throw new Error('Fotografia inválida ou ID não vinculado à auditoria.');
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORES.AUDITS, STORES.EVIDENCE, STORES.CONFLICTS], 'readwrite');
      const auditStore = tx.objectStore(STORES.AUDITS);
      const evidenceStore = tx.objectStore(STORES.EVIDENCE);
      const conflictStore = tx.objectStore(STORES.CONFLICTS);
      let failure = null, result = null;
      function abort(message, code = 'LOCAL_EVIDENCE_INVALID') {
        failure = Object.assign(new Error(message), { code });
        tx.abort();
      }
      const existingRequest = auditStore.get(audit.auditId);
      existingRequest.onerror = () => { failure = existingRequest.error; tx.abort(); };
      existingRequest.onsuccess = () => {
        const existing = existingRequest.result;
        if (!existing) {
          abort('O rascunho original não está mais salvo no dispositivo. A fotografia não foi anexada.');
          return;
        }
        if (existing.status === AUDIT_DATA.STATUS.COMPLETED ||
            audit.status === AUDIT_DATA.STATUS.COMPLETED ||
            existing.environmentId !== audit.environmentId ||
            (existing.ownerId || null) !== (audit.ownerId || null) ||
            (existing.localOwnerKey || null) !== (audit.localOwnerKey || null)) {
          abort('Fotografia não adicionada: auditoria concluída ou identificação divergente.');
          return;
        }
        const existingRefs = Array.isArray(existing.evidenceIds) ? existing.evidenceIds : [];
        if (existingRefs.includes(photo.evidenceId) ||
            !existingRefs.every(id => audit.evidenceIds.includes(id))) {
          abort('A fotografia está repetida ou sua versão não preserva as evidências anteriores.');
          return;
        }
        const request = evidenceStore.get(photo.evidenceId);
        request.onerror = () => { failure = request.error; tx.abort(); };
        request.onsuccess = () => {
          if (request.result) {
            abort('Já existe uma evidência com este identificador. Nenhum arquivo foi substituído.');
            return;
          }
          const expectedMutation = options.expectedMutationId ?? null;
          const outdated = (existing.mutationId ?? null) !== expectedMutation ||
            Boolean(existing.localConcurrentConflict);
          if (outdated) {
            const conflictId = 'CONFLICT-LOCAL_CONCURRENT_EDIT-' + audit.auditId + '-' +
              (crypto.randomUUID?.() || (Date.now() + '-' + Math.random().toString(36).slice(2)));
            failure = Object.assign(new Error(
              'Outra aba editou a auditoria. A fotografia e a tentativa foram preservadas para conferência.'
            ), { code: 'LOCAL_CONCURRENT_EDIT', conflictId });
            // A foto fica localmente guardada, mas NÃO é enviada ao servidor até
            // reconciliação. O snapshot do conflito referencia o seu evidenceId.
            const parked = { ...photo, syncState: 'CONFLICT',
              syncError: 'Fotografia anexada em uma aba desatualizada; revisar vínculo.' };
            const conflict = {
              conflictId, sourceAuditId: audit.auditId, environmentId: audit.environmentId,
              ownerId: audit.ownerId || existing.ownerId || null,
              reason: 'LOCAL_CONCURRENT_EDIT', resolutionState: 'UNRESOLVED',
              createdAt: new Date().toISOString(), localSnapshot: structuredClone(existing),
              remoteSnapshot: structuredClone(audit), evidenceManifest: [{
                evidenceId: photo.evidenceId, auditId: photo.auditId,
                mimeType: photo.mimeType || photo.blob.type, size: photo.blob.size,
                syncState: 'CONFLICT'
              }]
            };
            const addPhoto = evidenceStore.add(parked);
            addPhoto.onerror = () => { failure = addPhoto.error; tx.abort(); };
            const addConflict = conflictStore.add(conflict);
            addConflict.onerror = () => { failure = addConflict.error; tx.abort(); };
            const flag = auditStore.put({
              ...existing, syncState: 'CONFLICT', localConcurrentConflict: true,
              syncError: 'Edição simultânea com fotografia preservada para revisão.'
            });
            flag.onerror = () => { failure = flag.error; tx.abort(); };
            return;
          }
          audit.serverRevision = Math.max(Number(audit.serverRevision || 0),
            Number(existing.serverRevision || 0));
          const savePhoto = evidenceStore.add(photo);
          savePhoto.onerror = () => { failure = savePhoto.error; tx.abort(); };
          const saveAudit = auditStore.put(audit);
          saveAudit.onerror = () => { failure = saveAudit.error; tx.abort(); };
          result = audit;
        };
      };
      tx.oncomplete = () => {
        if (failure?.code === 'LOCAL_CONCURRENT_EDIT') reject(failure);
        else resolve(result);
      };
      tx.onabort = () => reject(failure || tx.error ||
        new Error('Transação cancelada: fotografia e vínculo não foram confirmados.'));
    });
  }

  // Um backup coerente precisa ler auditorias, evidências e conflitos
  // no MESMO snapshot IndexedDB, e não em três leituras separadas.
  async function readBackupSnapshot() {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORES.AUDITS, STORES.EVIDENCE, STORES.CONFLICTS], 'readonly');
      const result = {};
      for (const [key, storeName] of [
        ['audits', STORES.AUDITS], ['evidence', STORES.EVIDENCE], ['conflicts', STORES.CONFLICTS]
      ]) {
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => { result[key] = req.result; };
        req.onerror = () => tx.abort();
      }
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error || new Error('Falha ao ler snapshot do backup.'));
    });
  }

  // Fotografia baixada do Storage: não substituir blobs preexistentes.
  // Confirmar o vínculo e o proprietário dentro da transação local evita
  // recuperar arquivo de uma conta/sala que mudou durante o download.
  async function saveRecoveredEvidence(record) {
    const { auditId, ownerId, evidenceId, blob } = record || {};
    if (!auditId || !ownerId || !evidenceId || !(blob instanceof Blob) ||
        !blob.size || blob.size > 10 * 1024 * 1024)
      throw Error('Fotografia recuperada inválida.');
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORES.AUDITS, STORES.EVIDENCE], 'readwrite');
      const auditStore = tx.objectStore(STORES.AUDITS);
      const evidenceStore = tx.objectStore(STORES.EVIDENCE);
      let failure = null, saved = false;
      const readAudit = auditStore.get(auditId);
      readAudit.onerror = () => { failure = readAudit.error; tx.abort(); };
      readAudit.onsuccess = () => {
        const audit = readAudit.result;
        if (!audit || audit.ownerId !== ownerId ||
            !Array.isArray(audit.evidenceIds) ||
            !audit.evidenceIds.includes(evidenceId)) {
          failure = new Error('A auditoria mudou ou não autoriza esta fotografia.');
          tx.abort();
          return;
        }
        const readPhoto = evidenceStore.get(evidenceId);
        readPhoto.onerror = () => { failure = readPhoto.error; tx.abort(); };
        readPhoto.onsuccess = () => {
          const existing = readPhoto.result;
          if (existing?.blob instanceof Blob && existing.blob.size) return;
          if (existing && existing.auditId !== auditId) {
            failure = new Error('Evidência local de outra auditoria: nenhum arquivo substituído.');
            tx.abort();
            return;
          }
          const updated = {
            ...existing,
            evidenceId, auditId,
            nonConformityId: existing?.nonConformityId || null,
            description: existing?.description || record.description || evidenceId,
            createdAt: existing?.createdAt || record.createdAt || new Date().toISOString(),
            mimeType: record.mimeType || blob.type || 'application/octet-stream',
            size: blob.size, blob, sha256: record.sha256, storagePath: record.storagePath,
            syncState: 'SYNCED', syncError: null,
            remoteVerifiedAt: new Date().toISOString(),
            lastSyncedAt: new Date().toISOString()
          };
          const put = evidenceStore.put(updated);
          put.onerror = () => { failure = put.error; tx.abort(); };
          saved = true;
        };
      };
      tx.oncomplete = () => resolve({ saved });
      tx.onabort = () => reject(failure || tx.error || Error('Recuperação da foto cancelada.'));
    });
  }

  const getEvidence = evidenceId => requestResult(STORES.EVIDENCE, 'readonly', store => store.get(evidenceId));
  const listEvidence = () => requestResult(STORES.EVIDENCE, 'readonly', store => store.getAll());
  const saveEvidence = evidence => requestResult(STORES.EVIDENCE, 'readwrite', store => store.put(structuredClone(evidence)));
  const getMeta = key => requestResult(STORES.META, 'readonly', store => store.get(key));
  // Confirmações remotas não podem apagar alterações locais posteriores.
  // A comparação acontece DENTRO da mesma transação IndexedDB.
  async function saveRemoteAcknowledgment(record, sentMutationId) {
    const remote = normalizeAudit(record);
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.AUDITS, 'readwrite');
      const store = tx.objectStore(STORES.AUDITS);
      let result, superseded = false, failure = null;
      const read = store.get(remote.auditId);
      read.onerror = () => { failure = read.error; tx.abort(); };
      read.onsuccess = () => {
        const current = read.result;
        // Uma confirmação do servidor com respostas incompletas nunca pode apagar
        // respostas já armazenadas no navegador, mesmo se o ID de mutação
        // for o mesmo. Sinalizar divergência para análise manual.
        const missingAnswers = Boolean(current &&
          AUDIT_SYNC_CORE.hasMissingCollectedAnswers(current, remote));
        const safetyHold = Boolean(current?.localConcurrentConflict || current?.restoreReviewRequired);
        superseded = Boolean(current && current.mutationId !== sentMutationId) ||
          missingAnswers || safetyHold;
        result = superseded ? {
          ...current,
          ownerId: current.ownerId || remote.ownerId,
          localOwnerKey: current.ownerId || remote.ownerId ? null : current.localOwnerKey,
          serverRevision: Math.max(Number(current.serverRevision || 0), Number(remote.serverRevision || 0)),
          lastSyncedAt: remote.lastSyncedAt || current.lastSyncedAt,
          syncState: missingAnswers || safetyHold || current.syncState === 'CONFLICT' ? 'CONFLICT' : 'PENDING',
          syncError: missingAnswers
            ? 'A confirmação remota não contém respostas locais ou diverge do escopo; dados preservados para comparação.'
            : safetyHold || current.syncState === 'CONFLICT' ? current.syncError : null
        } : remote;
        const put = store.put(result);
        put.onerror = () => { failure = put.error; tx.abort(); };
      };
      tx.oncomplete = () => resolve({ audit: result, superseded });
      tx.onabort = () => reject(failure || tx.error || new Error('A confirmação remota não foi persistida.'));
    });
  }

  // Uma consulta remota pode terminar depois de uma nova edição no dispositivo.
  // A leitura e a decisão de substituir acontecem na MESMA transação IndexedDB.
  async function saveRemoteIfClean(record) {
    const remote = normalizeAudit(record);
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORES.AUDITS, 'readwrite');
      const store = tx.objectStore(STORES.AUDITS);
      let saved = false, protectedLocal = false, failure = null;
      const read = store.get(remote.auditId);
      read.onerror = () => { failure = read.error; tx.abort(); };
      read.onsuccess = () => {
        const current = read.result;
        // Um colaborador nunca deve perder o vínculo local com sua conta.
        // As versões pendentes, com erro ou conflito jamais são sobrescritas.
        if (current && (current.collaborationEditorId ||
            current.syncState !== 'SYNCED' ||
            Number(remote.serverRevision || 0) < Number(current.serverRevision || 0))) return;
        // Nunca deixar um snapshot remoto sem respostas substituir a coleta
        // preenchida e ainda existente neste dispositivo, mesmo quando a
        // versão local foi marcada SYNCED por um cliente anterior.
        if (current && AUDIT_SYNC_CORE.hasMissingCollectedAnswers(current, remote)) {
          protectedLocal = true;
          return;
        }
        const put = store.put(remote);
        put.onerror = () => { failure = put.error; tx.abort(); };
        saved = true;
      };
      tx.oncomplete = () => resolve({ saved, protectedLocal });
      tx.onabort = () => reject(failure || tx.error || new Error('Falha ao recuperar versão remota.'));
    });
  }

  const setMeta = (key, value) => requestResult(STORES.META, 'readwrite', store => store.put({ key, value }));
  const getConflict = conflictId => requestResult(STORES.CONFLICTS, 'readonly', store => store.get(conflictId));
  const listConflicts = () => requestResult(STORES.CONFLICTS, 'readonly', store => store.getAll());
  const saveConflict = conflict => requestResult(STORES.CONFLICTS, 'readwrite', store => store.put(structuredClone(conflict)));

  // Reconhecimento EXPLÍCITO, somente da classe de conflito entre abas.
  // Nenhum snapshot é descartado. A decisão e os estados permanecem atômicos.
  async function acknowledgeLocalConflict(auditId, expectedMutationId) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const tx = db.transaction([STORES.AUDITS, STORES.CONFLICTS], 'readwrite');
      const audits = tx.objectStore(STORES.AUDITS);
      const conflicts = tx.objectStore(STORES.CONFLICTS);
      let failure = null, result = null;
      const abort = message => {
        failure = new Error(message);
        tx.abort();
      };
      const lookup = audits.get(auditId);
      lookup.onerror = () => { failure = lookup.error; tx.abort(); };
      lookup.onsuccess = () => {
        const current = lookup.result;
        if (!current?.localConcurrentConflict ||
            (current.mutationId ?? null) !== (expectedMutationId ?? null)) {
          abort('O registro mudou ou não contém conflito entre abas pendente. Atualize o histórico sem apagar dados.');
          return;
        }
        const check = conflicts.index('sourceAuditId').getAll(auditId);
        check.onerror = () => { failure = check.error; tx.abort(); };
        check.onsuccess = () => {
          const list = check.result || [];
          const local = list.filter(item => item.reason === 'LOCAL_CONCURRENT_EDIT' &&
            item.resolutionState === 'UNRESOLVED');
          if (!local.length) {
            abort('Nenhum conflito entre abas pendente para esta auditoria.');
            return;
          }
          const hasOther = list.some(item => item.reason !== 'LOCAL_CONCURRENT_EDIT' &&
            item.resolutionState === 'UNRESOLVED');
          const keepBlocked = hasOther || Boolean(current.restoreReviewRequired);
          const next = {
            ...current, localConcurrentConflict: false,
            syncState: keepBlocked ? 'CONFLICT' : current.ownerId ? 'PENDING' : 'LOCAL_ONLY',
            syncError: keepBlocked
              ? current.syncError
              : 'Duas versões conferidas. A versão já salva foi mantida; a outra permanece no histórico.'
          };
          for (const conflict of local) {
            const mark = conflicts.put({ ...conflict,
              resolutionState: 'ACKNOWLEDGED', resolvedAt: new Date().toISOString(),
              resolution: 'KEEP_CURRENT_WITH_SNAPSHOTS' });
            mark.onerror = () => { failure = mark.error; tx.abort(); };
          }
          const save = audits.put(next);
          save.onerror = () => { failure = save.error; tx.abort(); };
          result = { auditId, acknowledged: local.length,
            remainsBlocked: keepBlocked, audit: next };
        };
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(failure || tx.error || new Error('Reconhecimento do conflito cancelado.'));
    });
  }

  async function listByEnvironment(environmentId) {
    // Índice por ambiente: evita varrer todas as salas em cada clique.
    let items;
    try {
      items = await requestResult(STORES.AUDITS, 'readonly',
        store => store.index('environmentId').getAll(environmentId));
    } catch (error) {
      // Compatibilidade com bases antigas que não possuam o índice.
      if (error.name !== 'NotFoundError') throw error;
      items = (await listAudits()).filter(item => item.environmentId === environmentId);
    }
    return items.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  async function listEvidenceByAudit(auditId) {
    try {
      return await requestResult(STORES.EVIDENCE, 'readonly',
        store => store.index('auditId').getAll(auditId));
    } catch (error) {
      if (error.name !== 'NotFoundError') throw error;
      return (await listEvidence()).filter(item => item.auditId === auditId);
    }
  }

  async function findActive(environmentId, owner) {
    const all = await listByEnvironment(environmentId);
    const active = all.filter(item => AUDIT_SYNC_CORE.isActiveAudit(item));
    const exact = active.find(item => !owner || AUDIT_SYNC_CORE.ownerKey(item) === owner);
    if (exact) return exact;
    // Compatibilidade v13/v14: um único rascunho sem proprietário continua com o mesmo ID.
    const legacyUnowned = active.filter(item => !AUDIT_SYNC_CORE.ownerKey(item));
    return legacyUnowned.length === 1 ? legacyUnowned[0] : null;
  }

  async function listRecoveries(environmentId = null) {
    const audits = await listAudits();
    const legacy = audits.filter(item => AUDIT_SYNC_CORE.isRecoveryAudit(item) && (!environmentId || item.environmentId === environmentId));
    const conflicts = (await listConflicts()).filter(item => !environmentId || item.environmentId === environmentId);
    return { legacy, conflicts };
  }

  async function listPending() {
    const [audits, evidence] = await Promise.all([listAudits(), listEvidence()]);
    const regularAudits = audits.filter(item => !AUDIT_SYNC_CORE.isRecoveryAudit(item));
    const regularIds = new Set(regularAudits.map(item => item.auditId));

    return {
      audits: regularAudits.filter(item => UNSENT_STATES.has(item.syncState)),
      evidence: evidence.filter(item =>
        regularIds.has(item.auditId) && UNSENT_STATES.has(item.syncState || 'LOCAL_ONLY')
      )
    };
  }

  async function evidenceSummary(auditId) {
    return AUDIT_SYNC_CORE.evidenceSummary(await listEvidenceByAudit(auditId));
  }

  async function evidenceManifest(auditId) {
    return (await listEvidenceByAudit(auditId)).map(item => ({
      evidenceId: item.evidenceId, auditId: item.auditId, nonConformityId: item.nonConformityId || null,
      description: item.description || null, mimeType: item.mimeType || item.blob?.type || null,
      size: Number(item.size || item.blob?.size || 0), sha256: item.sha256 || null,
      storagePath: item.storagePath || null, hasLocalBlob: Boolean(item.blob), syncState: item.syncState || 'LOCAL_ONLY'
    }));
  }

  async function getDeviceId() {
    const stored = await getMeta('deviceId');
    if (stored?.value) return stored.value;
    const value = crypto.randomUUID?.() || `device-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    await setMeta('deviceId', value);
    return value;
  }

  return Object.freeze({
    openDatabase, saveAudit, saveEvidenceWithAudit, saveRecoveredEvidence, readBackupSnapshot, saveRemoteAcknowledgment, saveRemoteIfClean, getAudit, listAudits, listByEnvironment, findActive, listRecoveries,
    saveEvidence, getEvidence, listEvidence, listEvidenceByAudit, listPending,
    saveConflict, getConflict, listConflicts, acknowledgeLocalConflict, evidenceManifest,
    getDeviceId, evidenceSummary
  });
})();

globalThis.AUDIT_STORAGE = AUDIT_STORAGE;
