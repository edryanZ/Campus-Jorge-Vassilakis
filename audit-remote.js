'use strict';

const AUDIT_REMOTE = (() => {
  const config = globalThis.SUPABASE_CONFIG || {};
  const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(config.url || '') && /^(sb_publishable_|eyJ)/.test(config.publishableKey || '') && !/SUBSTITUA|SEU-PROJETO/i.test(`${config.url}${config.publishableKey}`);
  const client = configured && globalThis.supabase?.createClient
    ? globalThis.supabase.createClient(config.url, config.publishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      global: { headers: { 'x-client-info': 'campus-jorge-vassilakis-v15' } }
    }) : null;
  const locks = new Map();
  const scheduled = new Map();
  const attempts = new Map();
  let lastAuthUserId = null;
  let syncing = false;
  const now = () => new Date().toISOString();
  // Limita consultas remotas: falha controlada sem apagar ou recriar rascunhos.
  async function queryWithDeadline(builder, description, ms = 9000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    try {
      const response = await builder.abortSignal(controller.signal);
      if (response.error) throw response.error;
      return response;
    } catch (error) {
      if (controller.signal.aborted)
        throw new Error(description + ' demorou além do limite. Verifique a conexão e tente novamente; os dados locais continuam preservados.');
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  const newId = prefix => `${prefix}-${crypto.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`}`;
  const dispatch = (name, detail = {}) => window.dispatchEvent(new CustomEvent(name, { detail }));

  async function sessionUser() {
    if (!client) return null;
    const { data, error } = await client.auth.getSession();
    return error ? null : data.session?.user || null;
  }

  async function ownerKey() {
    const user = await sessionUser();
    return user?.id || `LOCAL:${await AUDIT_STORAGE.getDeviceId()}`;
  }

  async function sha256(blob) {
    const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
    return [...new Uint8Array(hash)].map(value => value.toString(16).padStart(2, '0')).join('');
  }

  function remoteToLocal(row) {
    return {
      ...(row.private_payload || {}), auditId: row.id, environmentId: row.environment_id,
      status: row.status, createdAt: row.created_at, updatedAt: row.updated_at,
      completedAt: row.completed_at, ownerId: row.owner_id, localOwnerKey: null,
      isPublic: row.is_public, serverRevision: row.server_revision,
      mutationId: row.last_mutation_id, syncState: row.sync_complete ? 'SYNCED' : 'PENDING',
      syncError: null, lastSyncedAt: row.sync_complete ? now() : null
    };
  }

  const verifiedAccess = new Map();
  const accessInFlight = new Map();
  // Apenas rascunhos anônimos autorizados explicitamente pelo auditor atual.
  const approvedLocalAdoptions = new Map();
  async function approveLegacyAdoption(record) {
    const user = await sessionUser();
    const access = await getAccess();
    if (!user || !access?.canAudit || !record?.auditId || record.ownerId)
      throw new Error('A recuperação exige uma conta de auditor autorizada e um rascunho sem proprietário.');
    if (record.localOwnerKey && record.localOwnerKey !== `LOCAL:${await AUDIT_STORAGE.getDeviceId()}`)
      throw new Error('Este registro pertence a outro dispositivo.');
    approvedLocalAdoptions.set(record.auditId, user.id);
    return true;
  }
  async function getAccess({ forceRefresh = false } = {}) {
    if (!client) return null;
    const user = await sessionUser();
    if (!user) return null;
    const key = `audit-verified-access:${user.id}`;
    const cachedOffline = () => {
      let saved = verifiedAccess.get(user.id);
      if (!saved) {
        try { saved = JSON.parse(localStorage.getItem(key) || 'null'); }
        catch (_error) { saved = null; }
      }
      // Permite continuidade local por até 24h após autorização comprovada.
      // A ausência de rede não permite confirmar se um ADMIN foi rebaixado
      // ou teve o acesso revogado. Preservar apenas a coleta LOCAL da conta
      // que havia sido autorizada, sem permissões administrativas offline.
      if (saved?.userId === user.id && saved?.active && saved?.canAudit &&
          saved?.checkedAt > Date.now() - 86400000)
        return { ...saved, role: 'AUDITOR', admin: false,
          offline: true, limitedOfflineAccess: true };
      return { active: false, role: null, reviewStatus: 'OFFLINE', canAudit: false, admin: false, offline: true };
    };
    if (!navigator.onLine) return cachedOffline();
    // Evita várias leituras simultâneas do mesmo perfil e permite abrir
    // rascunhos autorizados rapidamente, sem cache longo de permissões.
    const recent = verifiedAccess.get(user.id);
    if (!forceRefresh && recent?.canAudit && !recent.offline && recent.checkedAt > Date.now() - 15000) return recent;
    if (accessInFlight.has(user.id)) return accessInFlight.get(user.id);
    const task = (async () => {
      let data;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);
      try {
        const response = await client.from('profiles')
          .select('role,active,display_name,review_status')
          .eq('user_id', user.id).abortSignal(controller.signal).maybeSingle();
        if (response.error) throw response.error;
        data = response.data;
      } catch (error) {
        // Internet conectada não garante que o Supabase esteja acessível.
        // Sem confirmação recente, não conceder acesso privado.
        const cached = cachedOffline();
        if (cached.canAudit) return cached;
        throw error;
      } finally {
        clearTimeout(timeout);
      }
      if ((await sessionUser())?.id !== user.id)
        throw new Error('A conta mudou durante a verificação de autorização.');
      const result = {
        userId: user.id, role: data?.role || null, active: Boolean(data?.active),
        displayName: data?.display_name || '', reviewStatus: data?.review_status || 'PENDING',
        canAudit: Boolean(data?.active && ['ADMIN', 'AUDITOR'].includes(data.role)),
        admin: Boolean(data?.active && data.role === 'ADMIN'),
        checkedAt: Date.now(), offline: false
      };
      verifiedAccess.set(user.id, result);
      try { localStorage.setItem(key, JSON.stringify(result)); } catch (_error) { /* Armazenamento indisponível. */ }
      return result;
    })();
    accessInFlight.set(user.id, task);
    try { return await task; }
    finally { if (accessInFlight.get(user.id) === task) accessInFlight.delete(user.id); }
  }

  async function requestAccount(displayName, email, password) {
    if (!client) throw new Error('Cadastro indisponível: Supabase não configurado.');
    const { data, error } = await client.auth.signUp({
      email: String(email).trim(), password,
      options: {
        emailRedirectTo: window.location.origin + window.location.pathname,
        data: { display_name: String(displayName).trim().slice(0, 120) }
      }
    });
    if (error) throw error;
    return data;
  }

  async function listAccessRequests() {
    const access = await getAccess();
    if (!access?.admin || access.offline) throw new Error('Apenas administradores conectados podem consultar solicitações.');
    const { data } = await queryWithDeadline(client.rpc('admin_list_access_requests'), 'Consulta de contas');
    return data || [];
  }

  async function reviewAccessRequest(userId, approve) {
    const access = await getAccess();
    if (!access?.admin || access.offline) throw new Error('Aprovação requer administrador conectado.');
    const { error } = await client.rpc('admin_review_access_request', {
      p_user_id: userId, p_approve: Boolean(approve)
    });
    if (error) throw error;
  }

  async function setPublication(auditId, publish) {
    const access = await getAccess();
    if (!access?.admin || access.offline) throw new Error('Somente administrador conectado pode publicar resultados.');
    const { error } = await client.rpc('authorize_audit_publication', {
      p_id: auditId, p_publish: Boolean(publish)
    });
    if (error) throw error;
  }

  async function getPublishedAudit(auditId) {
    if (!client || !navigator.onLine) throw new Error('Consulta pública requer conexão.');
    const { data, error } = await client.from('published_audits')
      .select('id,environment_id,status,public_payload,completed_at,updated_at,server_revision')
      .eq('id', auditId).maybeSingle();
    if (error) throw error;
    if (!data) throw new Error('Resultado não publicado ou indisponível.');
    return {
      auditId: data.id, environmentId: data.environment_id, status: data.status,
      data: data.public_payload?.data || {}, summary: data.public_payload?.summary || {},
      completedAt: data.completed_at, updatedAt: data.updated_at, publicOnly: true
    };
  }

  async function listActiveOccupancy() {
    const access = await getAccess();
    if (!client || !navigator.onLine || !access?.canAudit || access.offline) return [];
    const result = await queryWithDeadline(client.rpc('list_active_audit_occupancy'), 'Verificação de ocupação');
    return result.data || [];
  }

  async function requestAuditParticipation(auditId) {
    if (!(await getAccess())?.canAudit || !navigator.onLine)
      throw new Error('É necessário estar conectado com conta de auditor autorizada.');
    const { data, error } = await client.rpc('request_audit_participation', { p_audit_id: auditId });
    if (error) throw error;
    return data;
  }

  async function listMyParticipation() {
    if (!(await getAccess())?.canAudit || !navigator.onLine) return [];
    const { data, error } = await client.rpc('list_my_audit_participation');
    if (error) throw error;
    return data || [];
  }

  async function listAuditParticipationRequests() {
    const access = await getAccess();
    if (!access?.admin || access.offline || !navigator.onLine)
      throw new Error('A consulta de solicitações exige administrador conectado.');
    const { data } = await queryWithDeadline(client.rpc('admin_list_audit_participation_requests'), 'Consulta de participações');
    return data || [];
  }

  async function reviewAuditParticipation(auditId, requesterId, approve) {
    const access = await getAccess();
    if (!access?.admin || access.offline || !navigator.onLine)
      throw new Error('A decisão exige administrador conectado.');
    const { data, error } = await client.rpc('admin_review_audit_participation', {
      p_audit_id: auditId, p_requester_id: requesterId, p_approve: Boolean(approve)
    });
    if (error) throw error;
    return data;
  }

  async function getSharedAudit(auditId) {
    const initialUser = await sessionUser();
    const access = await getAccess();
    if (!initialUser || access?.userId !== initialUser.id ||
        !access.canAudit || access.offline || !navigator.onLine)
      throw new Error('É necessário estar conectado para continuar a auditoria compartilhada.');
    const { data, error } = await client.rpc('get_shared_audit', { p_audit_id: auditId });
    if (error) throw error;
    const row = Array.isArray(data) ? data[0] : data;
    if (!row) throw new Error('A auditoria compartilhada não está disponível.');
    const currentUser = await sessionUser();
    if (currentUser?.id !== initialUser.id)
      throw new Error('A conta mudou durante a consulta. Entre novamente para continuar a auditoria compartilhada.');
    const record = remoteToLocal(row);
    if (record.ownerId !== initialUser.id) record.collaborationEditorId = initialUser.id;
    return record;
  }

  async function findRemoteActive(environmentId) {
    // Sessão local + autorização verificada; evita uma segunda chamada HTTP de Auth.
    const user = await sessionUser();
    if (!client || !user || !navigator.onLine || !(await getAccess())?.canAudit) return null;
    const result = await queryWithDeadline(client.from('audits').select('*').eq('owner_id', user.id)
      .eq('environment_id', environmentId).in('status', ['DRAFT', 'IN_PROGRESS'])
      .order('updated_at', { ascending: false }).limit(1).maybeSingle(), 'Busca de rascunho remoto');
    return result.data ? remoteToLocal(result.data) : null;
  }

  async function resumeOrCreateActive(proposed) {
    const user = await sessionUser();
    if (!client || !user || !navigator.onLine || !(await getAccess())?.canAudit)
      return { skipped: true, audit: proposed };
    const mutationId = proposed.mutationId || newId('MUTATION');
    // O banco original já possui sync_audit() e índice único por ambiente.
    // Evitar uma chamada à RPC resume_or_create_active_audit ausente no banco,
    // que adicionava um erro HTTP e uma nova busca a cada nova auditoria.
    // Em caso de corrida, o índice único impede criar duas auditorias ativas.
    const call = await client.rpc('sync_audit', {
      p_id: proposed.auditId, p_environment_id: proposed.environmentId,
      p_status: proposed.status, p_private_payload: proposed,
      p_public_payload: AUDIT_SYNC_CORE.publicPayload(proposed),
      p_completed_at: null, p_is_public: false, p_expected_revision: 0,
      p_mutation_id: mutationId, p_device_id: await AUDIT_STORAGE.getDeviceId()
    });
    if (call.error) {
      if (AUDIT_SYNC_CORE.isActiveUniqueViolation(call.error)) {
        const existing = await findRemoteActive(proposed.environmentId);
        if (existing) return { resumed: true, audit: existing, recoveredFrom23505: true };
      }
      throw call.error;
    }
    const row = Array.isArray(call.data) ? call.data[0] : call.data;
    if (!row?.id) throw new Error('O Supabase não confirmou a criação da auditoria.');
    return { resumed: row.id !== proposed.auditId, audit: remoteToLocal(row) };
  }

  async function verifyEvidence(item, path, userId, hash) {
    const meta = await client.from('audit_evidence').select('id,audit_id,owner_id,storage_path,size_bytes,content_sha256').eq('id', item.evidenceId).maybeSingle();
    if (meta.error) throw meta.error;
    const size = Number(item.size || item.blob?.size || 0);
    if (!meta.data || meta.data.audit_id !== item.auditId || meta.data.owner_id !== userId || meta.data.storage_path !== path || Number(meta.data.size_bytes) !== size || meta.data.content_sha256 !== hash) {
      throw new Error('Metadado remoto divergente; a evidência local foi preservada.');
    }
    const slash = path.lastIndexOf('/');
    const listed = await client.storage.from(config.evidenceBucket || 'audit-evidence').list(path.slice(0, slash), { search: path.slice(slash + 1), limit: 2 });
    if (listed.error) throw listed.error;
    if (!listed.data?.some(object => object.name === path.slice(slash + 1))) throw new Error('O Storage não confirmou a presença da evidência.');
  }

  async function syncOneEvidence(item, userId) {
    if (!item.blob) throw new Error('Bytes locais da evidência indisponíveis.');
    Object.assign(item, { attemptCount: Number(item.attemptCount || 0) + 1, lastAttemptAt: now(), syncState: 'UPLOADING', syncError: null });
    await AUDIT_STORAGE.saveEvidence(item);
    const hash = item.sha256 || await sha256(item.blob);
    const path = AUDIT_SYNC_CORE.storagePath(userId, item.auditId, item.evidenceId, hash, item.mimeType);
    const upload = await client.storage.from(config.evidenceBucket || 'audit-evidence').upload(path, item.blob, { contentType: item.mimeType || 'application/octet-stream', upsert: false });
    if (upload.error && !/already exists|duplicate|resource already exists/i.test(upload.error.message || '')) throw upload.error;
    const inserted = await client.from('audit_evidence').insert({
      id: item.evidenceId, audit_id: item.auditId, owner_id: userId, storage_path: path,
      file_name: item.description || item.evidenceId, mime_type: item.mimeType || null,
      size_bytes: Number(item.size || item.blob.size || 0), content_sha256: hash,
      captured_at: item.createdAt || now()
    });
    if (inserted.error && !/duplicate|unique/i.test(`${inserted.error.code} ${inserted.error.message}`)) throw inserted.error;
    await verifyEvidence(item, path, userId, hash);
    Object.assign(item, { sha256: hash, storagePath: path, syncState: 'SYNCED', syncError: null, remoteVerifiedAt: now(), lastSyncedAt: now() });
    await AUDIT_STORAGE.saveEvidence(item);
    return item;
  }

  async function syncEvidenceForAudit(auditId, userId) {
    const [record, stored] = await Promise.all([
      AUDIT_STORAGE.getAudit(auditId), AUDIT_STORAGE.listEvidenceByAudit(auditId)
    ]);
    if (!record) throw Error('Auditoria local ausente ao confirmar fotografias.');
    const ids = new Set(record.evidenceIds || []);
    // Evidência criada em conflito mas não anexada à auditoria PRINCIPAL
    // fica preservada no dispositivo, porém não pode gerar upload órfão.
    const items = stored.filter(item => ids.has(item.evidenceId));
    for (const item of items) {
      if (item.syncState === 'CONFLICT') continue;
      if (item.syncState === 'SYNCED' && item.remoteVerifiedAt) continue;
      if (!navigator.onLine) { item.syncState = 'PENDING'; await AUDIT_STORAGE.saveEvidence(item); continue; }
      try { await syncOneEvidence(item, userId); }
      catch (error) {
        item.syncState = 'ERROR'; item.syncError = error.message || 'Falha no upload.';
        await AUDIT_STORAGE.saveEvidence(item);
      }
    }
    const refreshed = (await AUDIT_STORAGE.listEvidenceByAudit(auditId))
      .filter(item => ids.has(item.evidenceId));
    const present = new Set(refreshed.map(item => item.evidenceId));
    // Nunca sinalizar sincronização completa quando o manifesto cita uma
    // fotografia cuja linha ou cujos bytes não existem neste dispositivo.
    return [
      ...refreshed.map(item => item.syncState === 'CONFLICT'
        ? { ...item, syncState: 'ERROR', syncError: 'Fotografia em conflito, exige revisão.' }
        : item),
      ...[...ids].filter(id => !present.has(id)).map(id => ({
        evidenceId: id, auditId, syncState: 'ERROR',
        syncError: 'ID de fotografia presente no manifesto, mas não encontrado no dispositivo.'
      }))
    ];
  }

  // Recuperação EXPLÍCITA, iniciada pelo auditor, de fotos presentes no
  // Storage, mas ausentes no aparelho. Nunca sobrescreve uma foto local.
  async function recoverMissingEvidence(auditId) {
    if (!client || !navigator.onLine) throw Error('Conecte-se à internet para recuperar fotografias.');
    const user = await sessionUser();
    const access = await getAccess({ forceRefresh: true });
    if (!user || !access?.canAudit || access.offline || access.userId !== user.id)
      throw Error('Entre com a conta autorizada para recuperar fotografias.');
    const audit = await AUDIT_STORAGE.getAudit(auditId);
    if (!audit || audit.ownerId !== user.id)
      throw Error('A recuperação de fotografias está disponível apenas para o responsável pela auditoria.');
    const referenced = [...new Set(audit.evidenceIds || [])];
    if (referenced.length > 1000)
      throw Error('Há fotografias demais para recuperação nesta operação.');
    const localEvidence = await AUDIT_STORAGE.listEvidenceByAudit(auditId);
    const local = new Map(localEvidence.map(item => [item.evidenceId, item]));
    const missing = referenced.filter(id => {
      const entry = local.get(id);
      return !(entry?.blob instanceof Blob && entry.blob.size > 0);
    });
    const response = { requested: missing.length, recovered: 0, skipped: 0, errors: [] };
    for (let pos = 0; pos < missing.length; pos += 25) {
      const batch = missing.slice(pos, pos + 25);
      const result = await client.from('audit_evidence')
        .select('id,audit_id,owner_id,storage_path,size_bytes,content_sha256,mime_type,captured_at,file_name')
        .eq('audit_id', auditId).in('id', batch);
      if (result.error) throw result.error;
      const rows = new Map((result.data || []).map(item => [item.id, item]));
      for (const id of batch) {
        const row = rows.get(id);
        if (!row) {
          response.errors.push('Uma fotografia referenciada não foi encontrada no servidor.');
          continue;
        }
        try {
          const size = Number(row.size_bytes || 0);
          const hash = String(row.content_sha256 || '');
          const mimeType = row.mime_type || 'application/octet-stream';
          if (row.audit_id !== auditId || row.owner_id !== user.id ||
              !/^[0-9a-f]{64}$/.test(hash) ||
              !Number.isSafeInteger(size) || size < 1 || size > 10 * 1024 * 1024 ||
              row.storage_path !== AUDIT_SYNC_CORE.storagePath(user.id, auditId, id, hash, mimeType))
            throw Error('Metadados da fotografia não conferem com a auditoria.');
          const downloaded = await client.storage.from(config.evidenceBucket || 'audit-evidence')
            .download(row.storage_path);
          if (downloaded.error) throw downloaded.error;
          const blob = downloaded.data;
          if (!(blob instanceof Blob) || blob.size !== size || await sha256(blob) !== hash)
            throw Error('Fotografia recuperada com tamanho ou SHA-256 divergente.');
          const currentUser = await sessionUser();
          if (currentUser?.id !== user.id)
            throw Error('A conta mudou durante a recuperação; operação interrompida.');
          const saved = await AUDIT_STORAGE.saveRecoveredEvidence({
            auditId, ownerId: user.id, evidenceId: id, blob, mimeType,
            storagePath: row.storage_path, sha256: hash,
            description: row.file_name || id, createdAt: row.captured_at
          });
          if (saved.saved) response.recovered++;
          else response.skipped++;
        } catch (error) {
          if ((await sessionUser())?.id !== user.id)
            throw Error('A conta mudou durante a recuperação; interrompida por segurança.');
          // Não regravar, excluir ou falsificar evidências que falharam.
          response.errors.push(error?.message || 'Não foi possível validar uma fotografia.');
        }
      }
    }
    if (response.recovered) dispatch('audit:local-updated', { auditId });
    return response;
  }

  async function preserveConflict(local, remote, reason = 'REVISION') {
    const conflict = {
      conflictId: AUDIT_SYNC_CORE.conflictId(local, remote, reason),
      sourceAuditId: local.auditId || remote.auditId,
      environmentId: local.environmentId || remote.environmentId,
      ownerId: local.ownerId || remote.ownerId || null,
      reason, resolutionState: 'UNRESOLVED', createdAt: now(),
      localSnapshot: structuredClone(local), remoteSnapshot: structuredClone(remote),
      evidenceManifest: await AUDIT_STORAGE.evidenceManifest(local.auditId)
    };
    await AUDIT_STORAGE.saveConflict(conflict);
    dispatch('audit:conflict', { conflictId: conflict.conflictId, auditId: conflict.sourceAuditId, reason });
    return conflict;
  }

  function validateCompletedAudit(audit, shared = false) {
    if (audit.status !== 'COMPLETED') return;

    const result = AUDIT_VALIDATION.review(audit);
    if (result.valid) return;

    if (shared) {
      throw Error('A conclusão compartilhada contém ' + result.errors.length +
        ' pendência(s). Revise os campos e mantenha o registro local.');
    }
    throw Error('A auditoria concluída possui ' + result.errors.length +
      ' pendência(s) de validação. Dados preservados no dispositivo; nenhuma conclusão será enviada.');
  }

  async function syncSharedAuditOnce(record, user) {
    if (!record?.collaborationEditorId || record.collaborationEditorId !== user.id)
      return { skipped: true, reason: 'OTHER_OWNER' };
    const audit = structuredClone(record);
    audit.mutationId ||= newId('MUTATION');
    validateCompletedAudit(audit, true);
    const { data, error } = await client.rpc('sync_shared_audit', {
      p_id: audit.auditId,
      p_private_payload: audit,
      p_public_payload: AUDIT_SYNC_CORE.publicPayload(audit),
      p_status: audit.status,
      p_expected_revision: Number(audit.serverRevision || 0),
      p_mutation_id: audit.mutationId
    });
    if (error) {
      audit.syncState = String(error.code) === '40001' ? 'CONFLICT' : 'ERROR';
      audit.syncError = error.message;
      await AUDIT_STORAGE.saveRemoteAcknowledgment(audit, audit.mutationId);
      if (String(error.code) === '40001') {
        try {
          const remote = await getSharedAudit(audit.auditId);
          await preserveConflict(audit, remote, 'SHARED_REVISION_40001');
        } catch (_error) { /* O rascunho local permanece intacto. */ }
      }
      throw error;
    }
    const row = Array.isArray(data) ? data[0] : data;
    if (!row?.id || !row.server_revision)
      throw new Error('O servidor não confirmou a edição compartilhada.');
    const synced = { ...remoteToLocal(row), collaborationEditorId: user.id };
    const saved = await AUDIT_STORAGE.saveRemoteAcknowledgment(synced, audit.mutationId);
    dispatch('audit:sync-state', { auditId: saved.audit.auditId, state: saved.audit.syncState });
    return { synced: Boolean(row.sync_complete) && !saved.superseded, audit: saved.audit };
  }

  async function syncAuditOnce(record) {
    // A consulta de perfil e a RLS conferem autorização; evite chamada Auth extra.
    const user = await sessionUser();
    const access = await getAccess();
    if (!client || !user || !navigator.onLine || AUDIT_SYNC_CORE.isRecoveryAudit(record) || !access?.canAudit || access.offline)
      return { skipped: true, reason: access?.offline ? 'SERVER_UNAVAILABLE' : 'UNAUTHORIZED' };
    // Impede que um usuário sincronize registros privados pertencentes a outra conta
    // no mesmo dispositivo. Registros antigos sem dono continuam preservados.
    if (record.collaborationEditorId && record.collaborationEditorId !== user.id)
      return { skipped: true, reason: 'OTHER_EDITOR' };
    if (record.ownerId && record.ownerId !== user.id)
      return syncSharedAuditOnce(record, user);
    if (record.localOwnerKey && record.localOwnerKey !== `LOCAL:${await AUDIT_STORAGE.getDeviceId()}`)
      return { skipped: true, reason: 'OTHER_DEVICE' };
    if (!record.ownerId && approvedLocalAdoptions.get(record.auditId) !== user.id)
      return { skipped: true, reason: 'LEGACY_ADOPTION_NOT_APPROVED' };
    const audit = structuredClone(record);
    audit.ownerId ||= user.id;
    audit.localOwnerKey = null;
    audit.mutationId ||= newId('MUTATION');
    validateCompletedAudit(audit);
    audit.syncState = 'PENDING'; audit.syncError = null;
    // Não gravar um snapshot antigo por cima de uma edição mais nova.
    // A preparação usa a mesma transação atômica da confirmação remota.
    const prepared = await AUDIT_STORAGE.saveRemoteAcknowledgment(audit, record.mutationId);
    if (prepared.superseded) return { skipped: true, reason: 'NEW_LOCAL_EDIT' };
    approvedLocalAdoptions.delete(audit.auditId);
    const call = await client.rpc('sync_audit', {
      p_id: audit.auditId, p_environment_id: audit.environmentId, p_status: audit.status,
      p_private_payload: audit, p_public_payload: AUDIT_SYNC_CORE.publicPayload(audit),
      p_completed_at: audit.completedAt || null, p_is_public: false,
      p_expected_revision: Number(audit.serverRevision || 0), p_mutation_id: audit.mutationId,
      p_device_id: await AUDIT_STORAGE.getDeviceId()
    });
    if (call.error) {
      const isRevision = String(call.error.code) === '40001';
      const isDuplicate = AUDIT_SYNC_CORE.isActiveUniqueViolation(call.error);
      audit.syncState = isRevision || isDuplicate ? 'CONFLICT' : 'ERROR';
      audit.syncError = call.error.message;
      await AUDIT_STORAGE.saveRemoteAcknowledgment(audit, audit.mutationId);
      if (isRevision || isDuplicate) {
        const remote = isDuplicate ? await findRemoteActive(audit.environmentId) : await fetchRemoteById(audit.auditId);
        if (remote) await preserveConflict(audit, remote, isDuplicate ? 'ACTIVE_IDENTITY_23505' : 'REVISION_40001');
      }
      throw call.error;
    }
    let row = Array.isArray(call.data) ? call.data[0] : call.data;
    if (!row?.id || !row.server_revision) throw new Error('O Supabase não confirmou a revisão salva.');
    audit.serverRevision = row.server_revision;
    await AUDIT_STORAGE.saveRemoteAcknowledgment(audit, audit.mutationId);
    const evidence = await syncEvidenceForAudit(audit.auditId, user.id);
    const state = AUDIT_SYNC_CORE.aggregateState(true, evidence);
    const summary = AUDIT_SYNC_CORE.evidenceSummary(evidence);
    if (state !== 'SYNCED') {
      audit.syncState = state;
      audit.syncError = state === 'ERROR' ? 'Há evidência com erro de sincronização.' : 'Há evidência aguardando sincronização.';
      const saved = await AUDIT_STORAGE.saveRemoteAcknowledgment(audit, audit.mutationId);
      dispatch('audit:sync-state', { auditId: saved.audit.auditId, state: saved.audit.syncState, evidence: summary });
      return { synced: false, audit: saved.audit, evidence: summary };
    }
    const final = await client.rpc('finalize_audit_sync', { p_id: audit.auditId, p_expected_revision: Number(audit.serverRevision), p_mutation_id: audit.mutationId });
    if (final.error) throw final.error;
    row = Array.isArray(final.data) ? final.data[0] : final.data;
    if (!row?.sync_complete) throw new Error('O Supabase não confirmou todos os dados e evidências.');
    const syncedAudit = remoteToLocal(row);
    const saved = await AUDIT_STORAGE.saveRemoteAcknowledgment(syncedAudit, audit.mutationId);
    attempts.delete(audit.auditId);
    dispatch('audit:sync-state', { auditId: saved.audit.auditId, state: saved.audit.syncState, evidence: summary });
    return { synced: !saved.superseded, audit: saved.audit, evidence: summary };
  }

  async function fetchRemoteById(auditId) {
    const latest = await client.from('audits').select('*').eq('id', auditId).maybeSingle();
    if (latest.error) throw latest.error;
    return latest.data ? remoteToLocal(latest.data) : null;
  }

  function lockKey(record) {
    return AUDIT_SYNC_CORE.activeKey(AUDIT_SYNC_CORE.ownerKey(record), record.environmentId) || record.auditId;
  }

  async function syncAudit(record) {
    // Um conflito exige resolução humana; tentar novamente automaticamente
    // poderia substituir uma versão que foi preservada para análise.
    if (record?.syncState === 'CONFLICT') return { skipped: true, reason: 'UNRESOLVED_CONFLICT' };
    const access = await getAccess();
    if (!access?.canAudit || access.offline) return { skipped: true, reason: access?.offline ? 'SERVER_UNAVAILABLE' : 'UNAUTHORIZED' };
    const user = await sessionUser();
    const key = AUDIT_SYNC_CORE.activeKey(user?.id || AUDIT_SYNC_CORE.ownerKey(record), record.environmentId) || lockKey(record);
    const previous = locks.get(key) || Promise.resolve();
    const task = previous.catch(() => {}).then(async () => {
      const latest = await AUDIT_STORAGE.getAudit(record.auditId) || record;
      if (latest.syncState === 'CONFLICT')
        return { skipped: true, reason: 'UNRESOLVED_CONFLICT' };
      return syncAuditOnce(latest);
    });
    locks.set(key, task);
    return task.finally(() => { if (locks.get(key) === task) locks.delete(key); });
  }

  function scheduleSync(record, delay = 5000) {
    if (!record || AUDIT_SYNC_CORE.isRecoveryAudit(record) || record.syncState === 'CONFLICT')
      return Promise.resolve({ skipped: true, reason: 'UNRESOLVED_CONFLICT' });
    const existing = scheduled.get(record.auditId);
    if (existing) { clearTimeout(existing.timer); existing.resolve({ skipped: true, superseded: true }); }
    return new Promise(resolve => {
      const timer = setTimeout(async () => {
        scheduled.delete(record.auditId);
        try { resolve(await syncAudit(await AUDIT_STORAGE.getAudit(record.auditId) || record)); }
        catch (error) {
          const count = Number(attempts.get(record.auditId) || 0) + 1;
          attempts.set(record.auditId, count);
          if (navigator.onLine && count < 3 && !['23505', '40001'].includes(String(error.code))) {
            scheduleSync(record, [0, 2000, 8000][count] || 15000);
          }
          resolve({ synced: false, error });
        }
      }, delay);
      scheduled.set(record.auditId, { timer, resolve });
    });
  }

  async function flushSync(auditId = null) {
    const ids = auditId ? [auditId] : [...scheduled.keys()];
    const results = [];
    for (const id of ids) {
      const entry = scheduled.get(id);
      if (entry) { clearTimeout(entry.timer); scheduled.delete(id); }
      const record = await AUDIT_STORAGE.getAudit(id);
      if (record) results.push(await syncAudit(record));
    }
    return results;
  }

  async function pullRemote() {
    const access = await getAccess();
    const user = await sessionUser();
    if (!client || !user || !navigator.onLine || !access?.canAudit || access.offline)
      return { skipped: true, reason: access?.offline ? 'SERVER_UNAVAILABLE' : 'UNAUTHORIZED' };
    // Inclusive para ADMIN: copiar automaticamente somente rascunhos próprios.
    // Dados de terceiros são consultados sob demanda, não armazenados em massa.
    const result = await queryWithDeadline(
      client.from('audits').select('*').eq('owner_id', user.id)
        .order('updated_at', { ascending: false }).limit(500),
      'Recuperação de auditorias próprias');
    let conflicts = 0;
    for (const row of result.data || []) {
      if (row.owner_id !== user.id) continue;
      const remote = remoteToLocal(row);
      const local = await AUDIT_STORAGE.getAudit(remote.auditId);
      if (!local) {
        const logicalLocal = await AUDIT_STORAGE.findActive(remote.environmentId, remote.ownerId);
        if (logicalLocal && logicalLocal.auditId !== remote.auditId) {
          await preserveConflict(logicalLocal, remote, 'ACTIVE_IDENTITY');
          conflicts += 1;
        } else await AUDIT_STORAGE.saveRemoteIfClean(remote);
      }
      else if (local.syncState === 'SYNCED' && Number(remote.serverRevision) >= Number(local.serverRevision || 0)) {
        const recovery = await AUDIT_STORAGE.saveRemoteIfClean(remote);
        if (recovery.protectedLocal) {
          // A revisão do servidor está vazia, mas o dispositivo contém respostas.
          // Preservar ambas as versões para comparação, sem apagá-las ou unificá-las.
          const id = AUDIT_SYNC_CORE.conflictId(local, remote, 'LOCAL_ANSWERS_MISSING_REMOTE');
          if (!(await AUDIT_STORAGE.getConflict(id))) {
            await preserveConflict(local, remote, 'LOCAL_ANSWERS_MISSING_REMOTE');
          }
          conflicts += 1;
        }
      } else if (Number(remote.serverRevision || 0) > Number(local.serverRevision || 0) && ['PENDING', 'ERROR', 'CONFLICT', 'LOCAL_ONLY'].includes(local.syncState)) {
        await preserveConflict(local, remote, 'REMOTE_NEWER');
        conflicts += 1;
      }
    }
    dispatch('audit:remote-pulled', { count: result.data?.length || 0, conflicts });
    return { count: result.data?.length || 0, conflicts };
  }

  // Consulta somente leitura: RLS do Supabase restringe auditorias privadas
  // ao usuario autorizado. A view publicada expõe apenas payload sanitizado.
  async function listAccessibleAudits() {
    if (!client || !navigator.onLine) return { items: [], offline: !navigator.onLine, authenticated: false };
    const user = await sessionUser();
    const access = user ? await getAccess() : null;
    const items = [];
    const partialFailures = [];
    let privateCount = 0;
    if (user && access?.canAudit) {
      // RLS já restringe acesso por proprietário/ADMIN; repetir no cliente
      // como defesa em profundidade sem impedir a consulta administrativa.
      let authorizedQuery = client.from('audits')
        .select('id,environment_id,status,updated_at,completed_at,server_revision,owner_id,sync_complete,is_public');
      if (!access.admin) authorizedQuery = authorizedQuery.eq('owner_id', user.id);
      let owned = { data: [] };
      try {
        owned = await queryWithDeadline(authorizedQuery
          .order('updated_at', { ascending: false }).limit(1000), 'Consulta de auditorias autorizadas');
      } catch (error) {
        console.warn('[AuditCenter] Consulta privada parcial:', error);
        partialFailures.push('auditorias privadas');
      }
      privateCount = owned.data?.length || 0;
      for (const row of owned.data || []) {
        items.push({
          auditId: row.id, environmentId: row.environment_id, status: row.status,
          updatedAt: row.updated_at, completedAt: row.completed_at,
          serverRevision: row.server_revision, ownerId: row.owner_id,
          isPublic: Boolean(row.is_public), syncComplete: Boolean(row.sync_complete),
          syncState: row.sync_complete ? 'SYNCED' : 'PENDING',
          source: 'REMOTE', remoteOnly: true
        });
      }
    }
    // Metadados mínimos de ocupação, sem expor o payload privado de outro auditor.
    if (user && access?.canAudit) {
      const [occupiedTask, participationTask] = await Promise.allSettled([
        listActiveOccupancy(), listMyParticipation()
      ]);
      const occupancy = occupiedTask.status === 'fulfilled' ? occupiedTask.value : [];
      const participation = participationTask.status === 'fulfilled' ? participationTask.value : [];
      if (occupiedTask.status === 'rejected') partialFailures.push('ocupação das salas');
      if (participationTask.status === 'rejected') partialFailures.push('participações');
      const byAudit = new Map(participation.map(item => [item.audit_id, item.status]));
      for (const slot of occupancy) {
        const existing = items.find(item => item.auditId === slot.audit_id);
        if (existing) {
          existing.responsibleName = slot.responsible_name;
          continue;
        }
        items.push({
          auditId: slot.audit_id, environmentId: slot.environment_id,
          status: slot.status, updatedAt: slot.updated_at,
          responsibleName: slot.responsible_name,
          participationStatus: byAudit.get(slot.audit_id) || null,
          source: 'OCCUPANCY', occupancyOnly: true, remoteOnly: true, syncState: 'SYNCED'
        });
      }
    }
    let published = { data: [] };
    try {
      published = await queryWithDeadline(client.from('published_audits')
        .select('id,environment_id,status,updated_at,completed_at,server_revision')
        .order('updated_at', { ascending: false }).limit(1000), 'Consulta de resultados publicados');
    } catch (error) {
      if (!items.length) throw error;
      console.warn('[AuditCenter] Resultados públicos indisponíveis:', error);
      partialFailures.push('resultados publicados');
    }
    for (const row of published.data || []) {
      if (items.some(item => item.auditId === row.id)) continue;
      items.push({
        auditId: row.id, environmentId: row.environment_id, status: row.status,
        updatedAt: row.updated_at, completedAt: row.completed_at,
        serverRevision: row.server_revision, syncState: 'SYNCED',
        source: 'PUBLIC', publicOnly: true, remoteOnly: true
      });
    }
    return { items, authenticated: Boolean(user), offline: false,
      partialFailures, limited: (published.data?.length || 0) === 1000 || privateCount === 1000 };
  }

  // Resultado quantitativo privado, somente leitura e sem textos pessoais.
  async function listCompletedLighting() {
    if (!client || !navigator.onLine) throw Error('Conecte-se para consultar os resultados sincronizados.');
    const user = await sessionUser();
    const access = user && await getAccess({ forceRefresh: true });
    if (!access?.canAudit || access.offline) throw Error('Conta autorizada necessária.');
    let query = client.from('audits')
      .select('id,environment_id,owner_id,status,completed_at,updated_at,server_revision,sync_complete,lighting:private_payload->data->lighting')
      .eq('status', 'COMPLETED').eq('sync_complete', true);
    if (!access.admin) query = query.eq('owner_id', user.id);
    const result = await queryWithDeadline(query.order('completed_at', { ascending: false })
      .order('id', { ascending: true }).limit(1000), 'Consulta de iluminação concluída');
    const current = await sessionUser();
    const confirmed = current?.id === user.id && await getAccess({ forceRefresh: true });
    if (!confirmed?.canAudit || confirmed.offline || (access.admin && !confirmed.admin))
      throw Error('A sessão ou a autorização mudou durante a consulta.');
    const rows = result.data || [];
    const fields = ['total', 'led', 'fluorescent', 'other', 'working', 'defective'];
    return {
      limited: rows.length >= 1000,
      items: rows.filter(row => row.status === 'COMPLETED' && row.sync_complete === true &&
        (confirmed.admin || row.owner_id === user.id)).map(row => ({
        auditId: row.id, environmentId: row.environment_id, ownerId: row.owner_id,
        status: row.status, completedAt: row.completed_at, updatedAt: row.updated_at,
        serverRevision: row.server_revision, syncState: 'SYNCED',
        data: { lighting: Object.fromEntries(fields.filter(key => row.lighting?.[key] !== undefined)
          .map(key => [key, row.lighting[key]])) }
      }))
    };
  }

  // Histórico privado: consulta somente leitura e limitada ao ambiente.
  // A segurança dos registros permanece a cargo do RLS do Supabase.
  async function listPrivateHistory(environmentId) {
    const access = await getAccess();
    if (!client || !navigator.onLine || !access?.canAudit) return [];
    const user = await sessionUser();
    if (!user) return [];
    let query = client.from('audits')
      .select('id,environment_id,status,updated_at,completed_at,owner_id,server_revision,sync_complete')
      .eq('environment_id', environmentId);
    if (!access.admin) query = query.eq('owner_id', user.id);
    const result = await queryWithDeadline(
      query.order('updated_at', { ascending: false }).limit(50), 'Consulta de histórico remoto');
    return (result.data || []).map(row => ({
      auditId: row.id, environmentId: row.environment_id, status: row.status,
      updatedAt: row.updated_at, completedAt: row.completed_at, ownerId: row.owner_id,
      serverRevision: row.server_revision, syncComplete: row.sync_complete,
      syncState: row.sync_complete ? 'SYNCED' : 'PENDING', remoteOnly: true
    }));
  }

  async function getPrivateHistoryRecord(auditId) {
    const access = await getAccess();
    if (!client || !navigator.onLine || !access?.canAudit)
      throw new Error('Entre com uma conta de auditor autorizada e conectada para consultar o servidor.');
    const user = await sessionUser();
    if (!user) throw new Error('Sessão encerrada: entre novamente.');
    let query = client.from('audits').select('*').eq('id', auditId);
    if (!access.admin) query = query.eq('owner_id', user.id);
    const result = await queryWithDeadline(query.maybeSingle(), 'Consulta do registro remoto');
    if (!result.data) throw new Error('Registro não encontrado ou sem permissão de acesso.');
    return remoteToLocal(result.data);
  }

  async function listPublic(environmentId) {
    if (!client || !navigator.onLine) return [];
    const result = await client.from('published_audits').select('id,environment_id,status,public_payload,completed_at,updated_at,server_revision').eq('environment_id', environmentId).order('completed_at', { ascending: false });
    if (result.error) throw result.error;
    return (result.data || []).map(row => ({ ...(row.public_payload || {}), auditId: row.id, environmentId: row.environment_id, status: row.status, completedAt: row.completed_at, updatedAt: row.updated_at, serverRevision: row.server_revision, syncState: 'SYNCED', publicOnly: true }));
  }

  async function syncPending() {
    const access = await getAccess();
    if (syncing) return { skipped: true, reason: 'ALREADY_SYNCING' };
    if (!client || !navigator.onLine || !access?.canAudit || access.offline)
      return { skipped: true, reason: access?.offline ? 'SERVER_UNAVAILABLE' : 'UNAUTHORIZED' };
    syncing = true;
    let synced = 0; let failed = 0; let pendingEvidence = 0;
    dispatch('audit:sync-start');
    try {
      const pending = await AUDIT_STORAGE.listPending();
      const ids = new Set([...pending.audits.map(item => item.auditId), ...pending.evidence.map(item => item.auditId)]);
      for (const id of ids) {
        try {
          attempts.delete(id);
          const record = await AUDIT_STORAGE.getAudit(id);
          const user = await sessionUser();
          if (!record || (record.collaborationEditorId && record.collaborationEditorId !== user?.id) ||
              (record.ownerId && record.ownerId !== user?.id && record.collaborationEditorId !== user?.id) ||
              (!record.ownerId && approvedLocalAdoptions.get(record.auditId) !== user?.id) ||
              (record.localOwnerKey && record.localOwnerKey !== `LOCAL:${await AUDIT_STORAGE.getDeviceId()}`))
            continue;
          const result = await syncAudit(record);
          if (result?.synced) synced += 1;
          else if (!result?.skipped) { failed += 1; pendingEvidence += result?.evidence?.pending || result?.evidence?.errors || 0; }
        } catch (error) { failed += 1; console.error('[AuditRemote]', error); }
      }
      // O envio pode ter sido confirmado mesmo se o download de recuperação
      // falhar. Uma falha no pull não pode apagar a contagem de sucessos
      // nem fazer a interface informar que a sincronização inteira falhou.
      let recoveryError = null;
      try { await pullRemote(); }
      catch (error) {
        recoveryError = error?.message || String(error);
        console.warn('[AuditRemote] Envios processados; recuperação remota não concluída:', error);
      }
      return { synced, failed, pendingEvidence, recoveryError };
    } finally {
      syncing = false;
      dispatch('audit:sync-end', { synced, failed, pendingEvidence });
    }
  }

  async function signIn(email, password) {
    if (!client) throw new Error('Supabase ainda não foi configurado.');
    const result = await client.auth.signInWithPassword({ email, password });
    if (result.error) throw result.error;
    // Não iniciar sincronização antes de a interface ocultar as informações
    // da sessão anterior e confirmar o perfil da nova conta.
    return result.data.user;
  }
  function cancelScheduledSyncs() {
    for (const [, entry] of scheduled) {
      clearTimeout(entry.timer);
      entry.resolve({ skipped: true, reason: 'SESSION_CHANGED' });
    }
    scheduled.clear();
    attempts.clear();
  }
  async function signOut() {
    if (!client) return;
    cancelScheduledSyncs();
    const user = await sessionUser();
    const result = await client.auth.signOut();
    if (result.error) throw result.error;
    if (user) {
      verifiedAccess.delete(user.id);
      accessInFlight.delete(user.id);
      for (const [auditId, adoptedBy] of approvedLocalAdoptions) {
        if (adoptedBy === user.id) approvedLocalAdoptions.delete(auditId);
      }
      try { localStorage.removeItem(`audit-verified-access:${user.id}`); }
      catch (_error) { /* Armazenamento indisponível. */ }
    }
  }
  function onAuthStateChange(callback) {
    if (!client) {
      queueMicrotask(() => callback('UNCONFIGURED', null));
      return () => {};
    }
    // A Supabase alerta que aguardar chamadas da própria API dentro
    // do callback de autenticação pode bloquear o lock de sessão.
    // Agendar para depois do evento evita travar login e retomada da auditoria.
    const subscription = client.auth.onAuthStateChange((event, session) => {
      const user = session?.user || null;
      // SIGNED_IN também pode ocorrer com a MESMA conta, por exemplo após
      // retornar à aba. Cancelar apenas quando a identidade realmente muda,
      // ou no logout, para não perder sincronizações agendadas normalmente.
      const userId = user?.id || null;
      if (event === 'SIGNED_OUT' || userId !== lastAuthUserId) cancelScheduledSyncs();
      lastAuthUserId = userId;
      setTimeout(() => callback(event, user), 0);
    });
    // O SDK emite INITIAL_SESSION; não consultar a sessão uma segunda vez.
    return () => subscription.data.subscription.unsubscribe();
  }

  window.addEventListener('online', () => syncPending().catch(error => console.error('[AuditRemote]', error)));
  return Object.freeze({
    configured, client, sessionUser, ownerKey, signIn, signOut, requestAccount, getAccess, approveLegacyAdoption, listAccessRequests, reviewAccessRequest, setPublication, getPublishedAudit, onAuthStateChange,
    findRemoteActive, listActiveOccupancy, requestAuditParticipation, listMyParticipation, listAuditParticipationRequests, reviewAuditParticipation, getSharedAudit, resumeOrCreateActive, syncAudit, scheduleSync, flushSync, syncPending,
    pullRemote, recoverMissingEvidence, listPublic, listAccessibleAudits, listCompletedLighting, listPrivateHistory, getPrivateHistoryRecord, preserveConflict
  });
})();

globalThis.AUDIT_REMOTE = AUDIT_REMOTE;
