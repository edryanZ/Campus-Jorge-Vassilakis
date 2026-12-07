'use strict';

const AUDIT_APP = (() => {
  const modal = document.getElementById('auditModal');
  const content = document.getElementById('auditContent');
  const title = document.getElementById('auditTitle');
  const environmentLabel = document.getElementById('auditEnvironment');
  const saveState = document.getElementById('auditSaveState');
  let audit = null;
  let environment = null;
  let stepIndex = 0;
  let saveTimer = null;
  let previouslyFocusedElement = null;
  let isDirty = false;
  let editGeneration = 0;
  let editorUserId = null;
  let localSaveQueue = Promise.resolve();
  // Última mutação realmente persistida por esta aba, não a edição na tela.
  // O IndexedDB compara o valor na MESMA transação que grava a próxima edição.
  const persistedMutations = new Map();
  let localConflictAlertedFor = null;
  let localEditingBlockedId = null;
  let savingWrites = 0;
  let evidenceWriteActive = false;
  let completionInFlight = false;
  let evidenceSaveFinished = Promise.resolve();
  const openLocks = new Map();

  const uid = prefix => `${prefix}-${crypto.randomUUID?.() || `${Date.now()}-${crypto.getRandomValues(new Uint32Array(1))[0].toString(16)}`}`;
  const now = () => new Date().toISOString();
  const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));

  function createAudit(target, owner, correction = null) {
    const timestamp = now();
    // O ISO é UTC; campos de data/hora da coleta usam o relógio local
    // do dispositivo para evitar registrar o dia seguinte à noite.
    const clock = new Date();
    const pad = value => String(value).padStart(2, '0');
    const localDate = `${clock.getFullYear()}-${pad(clock.getMonth() + 1)}-${pad(clock.getDate())}`;
    const localTime = `${pad(clock.getHours())}:${pad(clock.getMinutes())}`;
    return {
      schemaVersion: 2,
      ...(!correction || correction.collectionScope === AUDIT_DATA.LIGHTING_SCOPE ? { collectionScope: AUDIT_DATA.LIGHTING_SCOPE } : {}),
      auditId: uid('AUDIT'),
      environmentId: target.environmentId,
      status: AUDIT_DATA.STATUS.DRAFT,
      createdAt: timestamp,
      updatedAt: timestamp,
      startedAt: null,
      completedAt: null,
      currentStep: 0,
      data: { identification: { date: localDate, startTime: localTime, inspector: '', responsible: '', notes: '' } },
      nonConformities: [],
      reviewedSteps: {},
      evidenceIds: [],
      // Retificação é uma nova auditoria; a concluída fica intocada.
      ...(correction ? {
        correctionOfAuditId: correction.auditId,
        correctionReason: correction.reason,
        correctionCreatedAt: timestamp
      } : {}),
      ownerId: owner?.startsWith('LOCAL:') ? null : owner,
      localOwnerKey: owner?.startsWith('LOCAL:') ? owner : null,
      isPublic: false,
      serverRevision: 0,
      mutationId: uid('MUTATION'),
      syncState: AUDIT_REMOTE.configured ? 'PENDING' : 'LOCAL_ONLY',
      syncError: null,
      lastSyncedAt: null
    };
  }

  async function openAudit(mapId, correction = null) {
    const target = AUDIT_DATA.getEnvironmentByMapId(mapId);
    if (!target) return;
    // Se outra auditoria estiver aberta, confirmar seu salvamento antes
    // de trocar o conteúdo do modal e o objeto ativo.
    if (audit && !modal.hidden) {
      await closeModal();
      if (!modal.hidden) return;
    }
    const requestId = ++historyRequestId; // Invalida todas as seleções anteriores, inclusive A→B→A.
    environment = target;
    audit = null;
    editorUserId = null;
    openModal();
    title.textContent = 'Abrindo auditoria';
    environmentLabel.textContent = `${target.blockName} · ${target.roomNumber ? `Sala ${target.roomNumber}` : target.name}`;
    content.innerHTML = '<div class="audit-empty"><h3>Verificando sua conta…</h3><p>Procurando primeiro o rascunho já salvo neste dispositivo.</p></div>';
    saveState.textContent = 'Nenhum dado foi alterado nesta etapa.';
    try {
      const access = currentAccess?.canAudit ? currentAccess : await AUDIT_REMOTE.getAccess();
      // Consultas iniciadas para outra sala ou tela não podem atualizar este modal.
      if (requestId !== historyRequestId || modal.hidden ||
          environment?.environmentId !== target.environmentId ||
          title.textContent !== 'Abrindo auditoria') return;
      if (!access?.canAudit) {
        const signedInUser = await AUDIT_REMOTE.sessionUser();
        if (requestId !== historyRequestId || modal.hidden ||
            environment?.environmentId !== target.environmentId) return;
        modal.hidden = true;
        openAuthModal();
        authStatus.className = 'auth-status is-error';
        authStatus.textContent = access?.reviewStatus === 'REJECTED'
          ? 'O acesso desta conta foi revogado. Consulte o administrador.'
          : access?.reviewStatus === 'OFFLINE'
            ? 'Não foi possível confirmar a autorização com o servidor. Reconecte sem limpar os dados do navegador.'
            : signedInUser
              ? `A sessão de ${signedInUser.email || 'sua conta'} está aberta, mas a permissão não foi confirmada. Use Minha conta para verificar o acesso.`
              : 'Entre com uma das contas aprovadas para continuar sua auditoria.';
        return;
      }
      const owner = await AUDIT_REMOTE.ownerKey();
      if (requestId !== historyRequestId || modal.hidden ||
          environment?.environmentId !== target.environmentId ||
          title.textContent !== 'Abrindo auditoria') return;
      const key = `${owner}::${target.environmentId}`;
      if (openLocks.has(key)) {
        // Uma abertura anterior da mesma sala pode ter sido cancelada ao trocar
        // de tela. Aguardar seu fim e iniciar uma abertura válida desta seleção.
        await openLocks.get(key);
        if (requestId !== historyRequestId || modal.hidden || audit) return;
      }
      content.innerHTML = '<div class="audit-empty"><h3>Abrindo a sala…</h3><p>Conferindo seu rascunho. Se esta for uma nova auditoria, será necessário verificar a ocupação no servidor.</p></div>';
      const task = openAuditLocked(target, owner, access, requestId, correction).then(() => {
        if (requestId === historyRequestId && !audit && !modal.hidden &&
            environment?.environmentId === target.environmentId &&
            title.textContent === 'Abrindo auditoria') {
          content.innerHTML = '<div class="audit-empty"><h3>Não foi possível abrir a auditoria</h3><p>Nenhum registro foi alterado. Verifique os avisos e tente novamente.</p><button type="button" data-audit-retry>Tentar novamente</button></div>';
          content.querySelector('[data-audit-retry]')?.addEventListener('click', () => openAudit(mapId));
        }
      }).catch(error => {
        console.error('[AuditOpen] Falha:', error);
        if (requestId === historyRequestId && !modal.hidden &&
            environment?.environmentId === target.environmentId &&
            title.textContent === 'Abrindo auditoria') {
          content.innerHTML = `<div class="audit-empty"><h3>Falha ao abrir a auditoria</h3><p>${escapeHtml(error.message || error)}</p><p>Seus registros locais não foram apagados.</p><button type="button" data-audit-retry>Tentar novamente</button></div>`;
          content.querySelector('[data-audit-retry]')?.addEventListener('click', () => openAudit(mapId));
        }
      }).finally(() => openLocks.delete(key));
      openLocks.set(key, task);
      return task;
    } catch (error) {
      console.error('[AuditAccess] Falha de autorização:', error);
      if (requestId !== historyRequestId || modal.hidden ||
          environment?.environmentId !== target.environmentId ||
          title.textContent !== 'Abrindo auditoria') return;
      content.innerHTML = `<div class="audit-empty"><h3>Falha ao verificar autorização</h3><p>${escapeHtml(error.message || error)}</p><p>O servidor pode estar lento. Nada foi apagado.</p><button type="button" data-access-retry>Tentar novamente</button></div>`;
      content.querySelector('[data-access-retry]')?.addEventListener('click', () => openAudit(mapId));
    }
  }

  async function openSharedAudit(auditId) {
    const expectedUser = await AUDIT_REMOTE.sessionUser();
    const access = await AUDIT_REMOTE.getAccess();
    if (!expectedUser || access?.userId !== expectedUser.id ||
        !access.canAudit || access.offline || !navigator.onLine) {
      window.alert('A participação compartilhada exige conexão e autorização atualizada.');
      return;
    }
    // Só retorna o payload completo depois da aprovação verificada no servidor.
    const remote = await AUDIT_REMOTE.getSharedAudit(auditId);
    if ((await AUDIT_REMOTE.sessionUser())?.id !== expectedUser.id)
      throw new Error('A sessão mudou durante a consulta. Entre novamente antes de editar.');
    if (!remote.collaborationEditorId) {
      const target = AUDIT_DATA.getEnvironment(remote.environmentId);
      if (target?.mapId) return openAudit(target.mapId);
      throw new Error('Ambiente não encontrado no mapa.');
    }
    const existing = await AUDIT_STORAGE.getAudit(auditId);
    if ((await AUDIT_REMOTE.sessionUser())?.id !== expectedUser.id)
      throw new Error('A sessão mudou durante a abertura da auditoria compartilhada.');
    // PENDING também pode significar evidência remota ainda não confirmada.
    // Só impedir a abertura quando houver edição local distinta da revisão remota.
    const hasLocalEdit = existing && ['LOCAL_ONLY', 'PENDING', 'ERROR', 'CONFLICT'].includes(existing.syncState) &&
      (existing.syncError || existing.syncState === 'LOCAL_ONLY' ||
       existing.syncState === 'CONFLICT' || existing.mutationId !== remote.mutationId);
    if (hasLocalEdit) {
      window.alert('Existe uma cópia local com alterações pendentes ou em conflito neste dispositivo. Ela foi preservada. Resolva a sincronização antes de abrir a versão compartilhada.');
      return;
    }
    const targetEnvironment = AUDIT_DATA.getEnvironment(remote.environmentId);
    if (!targetEnvironment) throw new Error('Ambiente da auditoria não encontrado no mapa.');
    if ((await AUDIT_REMOTE.sessionUser())?.id !== expectedUser.id)
      throw new Error('A sessão mudou; nenhuma cópia compartilhada foi aberta.');
    await AUDIT_STORAGE.saveAudit(remote, { allowRemoteMerge: true, enforceActiveUniqueness: true });
    if ((await AUDIT_REMOTE.sessionUser())?.id !== expectedUser.id) return;
    persistedMutations.set(remote.auditId, remote.mutationId ?? null);
    localEditingBlockedId = null;
    remote.reviewedSteps ||= {};
    environment = targetEnvironment;
    audit = remote;
    editorUserId = expectedUser.id;
    isDirty = false;
    stepIndex = Math.min(audit.currentStep || 0, AUDIT_DATA.stepsFor(audit).length - 1);
    openModal();
    renderStep();
    saveState.textContent = 'Participação autorizada · dados compartilhados · edição online';
  }

  async function openAuditLocked(target, owner, access, requestId, correction = null) {
    // A pessoa pode selecionar outra sala enquanto o Supabase responde.
    // Não recuperar, assumir ou abrir um formulário de uma seleção antiga.
    const isCurrent = () => requestId === historyRequestId && !modal.hidden &&
      environment?.environmentId === target.environmentId &&
      title.textContent === 'Abrindo auditoria';
    if (!isCurrent()) return;
    let local = await AUDIT_STORAGE.findActive(target.environmentId, owner);
    if (!isCurrent()) return;
    if (local?.collaborationEditorId && local.collaborationEditorId !== owner) {
      if (['LOCAL_ONLY','PENDING','ERROR','CONFLICT'].includes(local.syncState)) {
        window.alert('Existe uma edição compartilhada pendente neste dispositivo. O rascunho foi preservado e não será assumido por outra conta.');
        return;
      }
      local = null; // O proprietário buscará seu próprio registro remoto atualizado.
    }
    if (!local && !owner.startsWith('LOCAL:')) {
      const deviceKey = `LOCAL:${await AUDIT_STORAGE.getDeviceId()}`;
      if (!isCurrent()) return;
      local = await AUDIT_STORAGE.findActive(target.environmentId, deviceKey);
      if (!isCurrent()) return;
    }
    if (correction && local) {
      window.alert('Existe uma auditoria em andamento para esta sala. Conclua ou resolva esse rascunho antes de registrar uma retificação.');
      return;
    }
    // Já existe auditoria desta conta neste aparelho: abrir em seguida,
    // sem obrigar o usuário a esperar uma sequência de requisições remotas.
    // Conflitos posteriores são preservados pelo motor de sincronização.
    if (local && local.ownerId === owner && !local.collaborationEditorId)
      return showActiveDraft(local, owner, access);
    let ownedRemote = null;
    const canCheckRemote = AUDIT_REMOTE.configured && navigator.onLine &&
      !access.offline && !owner.startsWith('LOCAL:');
    // A ocupação e o rascunho existente são consultas independentes. Rodá-las
    // em paralelo evita duas esperas sequenciais na primeira visita à sala.
    const occupancyTask = canCheckRemote
      ? AUDIT_REMOTE.listActiveOccupancy().then(value => ({ value }), error => ({ error }))
      : null;
    if (canCheckRemote) {
      ownedRemote = await AUDIT_REMOTE.findRemoteActive(target.environmentId);
      if (!isCurrent()) return;
      if (ownedRemote && local && ownedRemote.auditId !== local.auditId) {
        await AUDIT_REMOTE.preserveConflict(local, ownedRemote, 'ACTIVE_IDENTITY');
        window.alert('Existe um rascunho remoto diferente para esta sala. O conflito foi preservado e nenhuma cópia será sobrescrita.');
        return;
      } else if (ownedRemote && !local) {
        await AUDIT_STORAGE.saveAudit(ownedRemote, { allowRemoteMerge: true, enforceActiveUniqueness: true });
        local = ownedRemote;
      }
    }
    if (correction && ownedRemote) {
      window.alert('Já existe uma auditoria ativa para esta sala no Supabase. Nenhuma retificação foi criada.');
      return;
    }
    if (canCheckRemote && !ownedRemote) {
      // Mesmo que haja rascunho local legado, a sala ocupada por outra
      // conta nunca pode ser assumida ou sincronizada automaticamente.
      // Não oferecer criação local quando há auditoria ativa de outro usuário.
      const checked = await occupancyTask;
      if (!isCurrent()) return;
      if (checked.error) {
        window.alert('Não foi possível verificar se já existe uma auditoria ativa nesta sala. Por segurança, tente novamente quando a consulta estiver disponível.');
        return;
      }
      const occupancy = checked.value;
      const occupied = occupancy.find(item => item.environment_id === target.environmentId);
      if (occupied && ownedRemote?.auditId !== occupied.audit_id &&
          !(local?.auditId === occupied.audit_id && local.ownerId === owner)) {
        const requests = await AUDIT_REMOTE.listMyParticipation();
        if (!isCurrent()) return;
        const status = requests.find(item => item.audit_id === occupied.audit_id)?.status;
        if (status === 'APPROVED') return openSharedAudit(occupied.audit_id);
        if (status === 'PENDING') {
          window.alert('A auditoria desta sala está sob responsabilidade de ' +
            (occupied.responsible_name || 'outro auditor') + '. Sua participação aguarda aprovação do administrador.');
          return;
        }
        if (window.confirm('Esta sala já está sendo auditada por ' +
          (occupied.responsible_name || 'outro auditor') +
          '. Deseja solicitar ao administrador autorização para participar da auditoria existente?')) {
          await AUDIT_REMOTE.requestAuditParticipation(occupied.audit_id);
          window.alert('Solicitação enviada. Você poderá continuar a auditoria após aprovação do administrador.');
        }
        return;
      }
    }
    if (!isCurrent()) return;
    if (local && !local.ownerId && !owner.startsWith('LOCAL:')) {
      const accepted = window.confirm(
        'Existe uma auditoria antiga neste dispositivo sem conta vinculada. Deseja assumir este rascunho na sua conta? ' +
        'Se escolher Cancelar, ele ficará preservado e não será enviado ao Supabase.'
      );
      if (!accepted) return;
      await AUDIT_REMOTE.approveLegacyAdoption(local);
    }
    if (!local) {
      if (correction) {
        const original = await AUDIT_STORAGE.getAudit(correction.auditId);
        const user = await AUDIT_REMOTE.sessionUser();
        if (!isCurrent()) return;
        if (!user || user.id !== owner || correction.ownerId !== owner ||
            !original || original.auditId !== correction.auditId ||
            original.ownerId !== owner ||
            original.environmentId !== target.environmentId ||
            original.status !== AUDIT_DATA.STATUS.COMPLETED ||
            original.syncState !== 'SYNCED' ||
            Number(original.serverRevision || 0) < 1 ||
            !String(correction.reason || '').trim() ||
            String(correction.reason).trim().length < 12) {
          window.alert('A retificação exige uma auditoria concluída, sincronizada e pertencente à sua conta, além de justificativa de pelo menos 12 caracteres. Nenhum registro foi modificado.');
          return;
        }
      }
      // Não iniciar rascunho novo offline sem conferir a ocupação global.
      // Uma auditoria já existente no dispositivo continua acessível offline.
      if (AUDIT_REMOTE.configured && (!navigator.onLine || access.offline)) {
        window.alert('Para iniciar uma nova auditoria, conecte-se à internet para verificar se o ambiente já está sendo auditado. Auditorias existentes neste dispositivo continuam preservadas.');
        return;
      }
      const proposed = createAudit(environment, owner, correction);
      if (AUDIT_REMOTE.configured && navigator.onLine && !access.offline && !owner.startsWith('LOCAL:')) {
        try {
          const result = await AUDIT_REMOTE.resumeOrCreateActive(proposed);
          if (correction && (result.resumed ||
              result.audit?.auditId !== proposed.auditId)) {
            window.alert('O Supabase encontrou uma auditoria ativa diferente nesta sala. Ela não foi alterada e a retificação não foi criada.');
            return;
          }
          local = result.audit;
          if (!isCurrent()) return;
        } catch (error) {
          // Sem confirmação remota, não criar um novo rascunho ativo:
          // outro auditor pode ter ocupado a sala entre a consulta e o RPC.
          console.warn('[AuditRemote] Criação não confirmada; ambiente protegido contra duplicidade.', error);
          window.alert('Não foi possível confirmar a criação da auditoria no servidor. Nenhum novo rascunho foi criado. Atualize e tente novamente.');
          return;
        }
      } else local = proposed;
      try {
        await AUDIT_STORAGE.saveAudit(local, { allowRemoteMerge: true, enforceActiveUniqueness: true });
      } catch (error) {
        if (error.code !== 'LOCAL_ACTIVE_CONFLICT') throw error;
        local = await AUDIT_STORAGE.getAudit(error.existingAuditId);
      }
    }
    if (!isCurrent()) return;
    return showActiveDraft(local, owner, access);
  }

  async function showActiveDraft(record, owner, access) {
    if (!record || AUDIT_SYNC_CORE.isRecoveryAudit(record)) return;
    if (record.syncState === 'CONFLICT' || record.localConcurrentConflict || record.restoreReviewRequired) {
      // Não permitir editar outra vez apenas por abrir pelo mapa:
      // o conflito deve permanecer íntegro e bloqueado até revisão.
      audit = null;
      editorUserId = null;
      environment = AUDIT_DATA.getEnvironment(record.environmentId) || environment;
      openModal();
      renderLocalAuditDetails(record, environment?.mapId);
      saveState.textContent = '⚠ Auditoria em conflito. Consulte o histórico e as duas versões antes de continuar. Nenhum envio automático foi iniciado.';
      return;
    }
    persistedMutations.set(record.auditId, record.mutationId ?? null);
    localConflictAlertedFor = null;
    localEditingBlockedId = null;
    record.reviewedSteps ||= {};
    audit = record;
    editorUserId = owner;
    isDirty = false;
    ++editGeneration;
    stepIndex = Math.min(audit.currentStep || 0, AUDIT_DATA.stepsFor(audit).length - 1);
    if (audit.status === AUDIT_DATA.STATUS.DRAFT || !audit.startedAt) {
      audit.status = AUDIT_DATA.STATUS.IN_PROGRESS;
      audit.startedAt ||= now();
      markDirty();
    }
    openModal();
    renderStep();
    await saveNow({ scheduleRemote: false });
    // "Sincronizado" significa que o snapshot foi salvo, não que as nove
    // etapas contenham respostas. Esclarecer a retomada na própria tela.
    saveState.textContent = AUDIT_SYNC_CORE.hasCollectedAnswers(audit)
      ? `✓ Rascunho aberto · etapa ${stepIndex + 1} de ${AUDIT_DATA.stepsFor(audit).length}`
      : 'Rascunho aberto · ainda sem respostas preenchidas (somente data e hora).';
    if (AUDIT_REMOTE.configured && navigator.onLine && !access.offline &&
        ['LOCAL_ONLY', 'PENDING', 'ERROR'].includes(audit.syncState)) {
      AUDIT_REMOTE.scheduleSync(audit).catch(error => console.warn('[AuditRemote]', error));
    }
  }

  // Exibe os campos efetivamente persistidos, sem gravar, sincronizar ou
  // modificar o rascunho. O resumo do histórico não é um relatório de dados.
  function renderLocalAuditDetails(item, mapId, source = 'local') {
    if (!item) return;
    title.textContent = source === 'remote' ? 'Dados no Supabase'
      : source === 'conflict-current' ? 'Conflito: versão já salva'
        : source === 'conflict-attempt' ? 'Conflito: tentativa de outra aba'
          : 'Dados neste dispositivo';
    const sections = [
      ['identification', 'Identificação'], ['lighting', 'Iluminação'],
      ['airConditioning', 'Climatização'], ['equipment', 'Equipamentos'],
      ['waterWaste', 'Água e resíduos'], ['conditions', 'Condições ambientais'],
      ['infrastructure', 'Infraestrutura'], ['nonConformities', 'Não conformidades']
    ];
    const nameMap = {
      date: 'Data', startTime: 'Hora de início', inspector: 'Auditor',
      responsible: 'Responsável', notes: 'Observações', total: 'Total',
      led: 'LED', fluorescent: 'Fluorescentes', working: 'Funcionando',
      defective: 'Defeituosas', other: 'Outras', units: 'Unidades',
      hasAC: 'Possui ar-condicionado', temperature: 'Temperatura (°C)',
      noiseDb: 'Ruído (dB)', lux: 'Iluminância (lux)',
      thermalComfort: 'Conforto térmico', ventilation: 'Ventilação',
      naturalLight: 'Luz natural', source: 'Fonte da informação',
      installedPower: 'Potência instalada', estimatedConsumption: 'Consumo estimado',
      category: 'Categoria', priority: 'Prioridade',
      description: 'Descrição', recommendation: 'Recomendação',
      location: 'Localização', deadline: 'Prazo'
    };
    const stringify = value => typeof value === 'boolean' ? (value ? 'Sim' : 'Não')
      : typeof value === 'object' ? JSON.stringify(value) : String(value);
    const visible = value => value !== '' && value !== null && value !== undefined;
    const renderValues = values => Object.entries(values || {})
      .filter(([key, value]) => visible(value) && key !== 'nonConformities')
      .map(([key, value]) => {
        const formatted = Array.isArray(value)
          ? value.map((entry, index) => `<div class="public-audit-field"><dt>Item ${index + 1}</dt><dd>${escapeHtml(stringify(entry))}</dd></div>`).join('')
          : `<div class="public-audit-field"><dt>${escapeHtml(nameMap[key] || key)}</dt><dd>${escapeHtml(stringify(value))}</dd></div>`;
        return formatted;
      }).join('');
    const blocks = sections.map(([key, label]) => {
      const data = key === 'nonConformities' ? item.nonConformities : item.data?.[key];
      const rows = Array.isArray(data)
        ? data.map((entry, index) => `<section class="public-audit-section"><h4>Registro ${index + 1}</h4><dl>${renderValues(entry)}</dl></section>`).join('')
        : data && typeof data === 'object' ? `<dl>${renderValues(data)}</dl>` : '';
      return rows ? `<section class="public-audit-section"><h3>${label}</h3>${rows}</section>` : '';
    }).filter(Boolean);
    content.innerHTML = `<div class="audit-history">
      <p class="audit-note">${source === 'remote'
        ? 'Consulta somente leitura dos dados confirmados no Supabase. Nenhum registro local será substituído.'
        : source === 'conflict-current'
          ? 'Versão anterior preservada na ocorrência do conflito. Nenhuma mudança será gravada ao consultar.'
          : source === 'conflict-attempt'
            ? 'Tentativa de edição feita em outra aba. Esta cópia está guardada no histórico, mas NÃO foi aplicada à auditoria principal.'
            : 'Consulta somente leitura dos dados armazenados neste navegador. A sincronização remota é verificada separadamente.'}</p>
      <p class="sync-badge">${escapeHtml(statusLabel(item.status))} · ${escapeHtml(syncLabel(item.syncState))} · revisão remota ${Number(item.serverRevision || 0)}</p>
      ${item.correctionOfAuditId
        ? `<p class="audit-note"><strong>Retificação da auditoria:</strong> ${escapeHtml(item.correctionOfAuditId)}. <strong>Justificativa:</strong> ${escapeHtml(item.correctionReason || '')}. O registro original permanece inalterado.</p>`
        : ''}
      ${blocks.length ? blocks.join('') : '<p>Nenhum campo preenchido encontrado nesta cópia.</p>'}
      <p>${Number(item.evidenceIds?.length || 0)} fotografia(s) referenciada(s) neste registro.</p>
      <button class="audit-secondary" type="button" data-back-history>Voltar ao histórico</button>
    </div>`;
    content.querySelector('[data-back-history]')?.addEventListener('click', () => openHistory(mapId));
  }

  let historyRequestId = 0;

  // O histórico nunca usa pullRemote(): uma consulta não deve sobrescrever
  // um rascunho local nem impedir a abertura da janela.
  async function openHistory(mapId) {
    const target = AUDIT_DATA.getEnvironmentByMapId(mapId);
    if (!target) return;
    if (audit && !modal.hidden) {
      await closeModal();
      if (!modal.hidden) return;
    }
    const requestId = ++historyRequestId;
    environment = target;
    audit = null;
    editorUserId = null;
    openModal();
    title.textContent = 'Histórico de auditorias';
    environmentLabel.textContent = `${target.blockName} · ${target.roomNumber ? `Sala ${target.roomNumber}` : target.name}`;
    saveState.textContent = 'Histórico de auditorias · consulta sem alterar seus registros';
    content.innerHTML = '<div class="audit-empty"><h3>Consultando este dispositivo…</h3><p>Seus dados locais são consultados antes da rede.</p></div>';
    const isCurrent = () => requestId === historyRequestId && !modal.hidden
      && title.textContent === 'Histórico de auditorias'
      && environment?.environmentId === target.environmentId;
    try {
      let access = currentAccess?.canAudit ? currentAccess : null;
      if (!access) access = await AUDIT_REMOTE.getAccess();
      if (!isCurrent()) return;
      if (!access?.canAudit) {
        const message = access?.reviewStatus === 'OFFLINE'
          ? 'Não foi possível validar a autorização. Conecte-se à internet sem apagar o armazenamento do navegador.'
          : 'Entre com uma conta aprovada para consultar as auditorias privadas deste ambiente.';
        content.innerHTML = `<div class="audit-empty"><h3>Acesso necessário</h3><p>${escapeHtml(message)}</p><p>O histórico vazio não significa que seus registros foram apagados.</p><button type="button" class="audit-primary" data-history-login>Minha conta</button></div>`;
        content.querySelector('[data-history-login]')?.addEventListener('click', openAuthModal);
        return;
      }
      const owner = await AUDIT_REMOTE.ownerKey();
      const deviceKey = `LOCAL:${await AUDIT_STORAGE.getDeviceId()}`;
      const all = await AUDIT_STORAGE.listByEnvironment(target.environmentId);
      if (!isCurrent()) return;
      const locals = all.filter(item =>
        !AUDIT_SYNC_CORE.isRecoveryAudit(item) &&
        (access.admin || AUDIT_SYNC_CORE.ownerKey(item) === owner ||
         (item.ownerId == null && AUDIT_SYNC_CORE.ownerKey(item) === deviceKey)));
      const fullRecoveries = await AUDIT_STORAGE.listRecoveries(target.environmentId);
      const recoveries = {
        legacy: access.admin ? fullRecoveries.legacy : [],
        conflicts: fullRecoveries.conflicts.filter(item =>
          access.admin || item.ownerId === owner ||
          (item.ownerId == null &&
            (AUDIT_SYNC_CORE.ownerKey(item.localSnapshot || {}) === deviceKey ||
             AUDIT_SYNC_CORE.ownerKey(item.remoteSnapshot || {}) === deviceKey)))
      };
      const evidenceByAudit = new Map(await Promise.all(locals.map(async item =>
        [item.auditId, await AUDIT_STORAGE.evidenceSummary(item.auditId)])));
      const missingPhotosByAudit = new Map(await Promise.all(locals.map(async item => {
        const all = await AUDIT_STORAGE.listEvidenceByAudit(item.auditId);
        const available = new Set(all.filter(row => row.blob instanceof Blob && row.blob.size)
          .map(row => row.evidenceId));
        return [item.auditId, (item.evidenceIds || []).filter(id => !available.has(id)).length];
      })));
      if (!isCurrent()) return;

      const renderHistory = (remoteItems = null, remoteError = null) => {
        if (!isCurrent()) return;
        const cards = [];
        for (const item of locals) {
          const allowedResume = item.status !== AUDIT_DATA.STATUS.COMPLETED &&
            item.syncState !== 'CONFLICT' && !item.localConcurrentConflict &&
            !item.restoreReviewRequired &&
            (AUDIT_SYNC_CORE.ownerKey(item) === owner ||
             (item.ownerId == null && AUDIT_SYNC_CORE.ownerKey(item) === deviceKey));
          cards.push(`<article><strong>Este dispositivo · ${escapeHtml(statusLabel(item.status))}</strong>
            <span>${escapeHtml(new Date(item.updatedAt).toLocaleString('pt-BR'))}</span>
            <small class="sync-badge">${escapeHtml(syncLabel(item.syncState))}</small>
            <small>${AUDIT_VALIDATION.isLighting(item) ? 'Escopo: iluminação' : 'Escopo: auditoria completa'}</small>
            <small>Revisão das etapas: ${AUDIT_VALIDATION.requiredStepsFor(item).filter(step => item.reviewedSteps?.[step] === true).length} de ${AUDIT_VALIDATION.requiredStepsFor(item).length}.</small>
            ${evidenceStatusMarkup(evidenceByAudit.get(item.auditId))}
            ${missingPhotosByAudit.get(item.auditId)
              ? `<small>⚠ ${missingPhotosByAudit.get(item.auditId)} arquivo(s) de fotografias não disponíveis neste dispositivo.</small>`
              : ''}
            ${missingPhotosByAudit.get(item.auditId) && item.ownerId === owner &&
                navigator.onLine && !access.offline
              ? `<button type="button" data-recover-photos="${escapeHtml(item.auditId)}">Recuperar fotografias do Supabase</button>`
              : ''}
            ${!AUDIT_SYNC_CORE.hasCollectedAnswers(item) ? '<small>Registro existente, porém sem respostas preenchidas além da data e hora. Continuar não cria outra auditoria.</small>' : ''}
            ${item.correctionOfAuditId
              ? `<small>Retificação vinculada à auditoria ${escapeHtml(item.correctionOfAuditId)} · Motivo: ${escapeHtml(item.correctionReason || '')}</small>`
              : ''}
            ${item.status === 'COMPLETED' && item.ownerId === owner &&
                item.syncState === 'SYNCED' && Number(item.serverRevision || 0) >= 1 &&
                navigator.onLine && !access.offline
              ? `<button type="button" data-start-correction="${escapeHtml(item.auditId)}">Registrar retificação em nova auditoria</button>`
              : ''}
            <button type="button" data-local-details="${escapeHtml(item.auditId)}">Ver dados preenchidos</button>
            ${allowedResume ? `<button type="button" data-resume="${escapeHtml(item.auditId)}">Continuar auditoria</button>` : ''}
            </article>`);
        }
        for (const item of remoteItems || []) {
          const local = locals.find(value => value.auditId === item.auditId);
          cards.push(`<article><strong>Supabase · ${escapeHtml(statusLabel(item.status))}</strong>
            <span>${escapeHtml(new Date(item.updatedAt).toLocaleString('pt-BR'))}</span>
            <small class="sync-badge">Revisão ${Number(item.serverRevision || 0)} · ${item.syncComplete ? 'Confirmada' : 'Em sincronização'}</small>
            ${local ? '<small>Compare esta cópia com os dados salvos no dispositivo.</small>' : '<small>Registro recuperável do servidor, sem alterar o dispositivo.</small>'}
            <button type="button" data-remote-details="${escapeHtml(item.auditId)}">Ver dados no Supabase</button>
            ${!local && item.status !== AUDIT_DATA.STATUS.COMPLETED && item.ownerId === owner
              ? '<button type="button" data-remote-resume>Retomar esta auditoria</button>' : ''}
            </article>`);
        }
        for (const item of recoveries.legacy) {
          cards.push(`<article><strong>Cópia antiga de recuperação</strong><span>${escapeHtml(new Date(item.updatedAt).toLocaleString('pt-BR'))}</span><small>Preservada, sem sincronização automática</small></article>`);
        }
        for (const item of recoveries.conflicts) {
          const isLocal = item.reason === 'LOCAL_CONCURRENT_EDIT';
          const canAcknowledge = isLocal && item.resolutionState === 'UNRESOLVED' &&
            (item.ownerId === owner ||
             (item.ownerId == null &&
               AUDIT_SYNC_CORE.ownerKey(item.localSnapshot || {}) === deviceKey));
          cards.push(`<article><strong>${isLocal ? 'Conflito entre abas' : 'Conflito preservado'}</strong>
            <small>${escapeHtml(isLocal
              ? 'Duas versões locais preservadas: a tentativa de outra aba não substituiu a auditoria.'
              : 'As duas versões foram mantidas para comparação antes de sincronizar.')}</small>
            ${item.localSnapshot
              ? `<button type="button" data-conflict-current="${escapeHtml(item.conflictId)}">Ver versão preservada</button>` : ''}
            ${item.remoteSnapshot
              ? `<button type="button" data-conflict-attempt="${escapeHtml(item.conflictId)}">${isLocal ? 'Ver tentativa da outra aba' : 'Ver segunda versão'}</button>` : ''}
            ${canAcknowledge
              ? `<button type="button" data-conflict-ack="${escapeHtml(item.conflictId)}">Reconhecer conflito e manter versão já salva</button>`
              : isLocal && item.resolutionState === 'ACKNOWLEDGED'
                ? '<small>Conflito reconhecido · duas cópias mantidas no histórico</small>' : ''}
            </article>`);
        }
        const state = remoteItems === null
          ? '<p class="audit-note">Consultando o Supabase em segundo plano…</p>'
          : remoteError
            ? `<p class="audit-note">Servidor indisponível: ${escapeHtml(remoteError.message || remoteError)}. Os dados locais permanecem intactos.</p>`
            : '<p class="audit-note">Consulta concluída. O histórico não alterou os registros salvos.</p>';
        content.innerHTML = `<div class="audit-history">${cards.length ? cards.join('') : '<div class="audit-empty"><h3>Nenhum registro exibido ainda</h3><p>Não há cópia local autorizada para esta sala. Aguarde a consulta ao servidor; não inicie outra auditoria antes de confirmar.</p></div>'}${state}</div>`;
        content.querySelectorAll('[data-local-details]').forEach(button =>
          button.addEventListener('click', () => {
            const item = locals.find(record => record.auditId === button.dataset.localDetails);
            if (item) renderLocalAuditDetails(item, mapId);
          }));
        content.querySelectorAll('[data-start-correction]').forEach(button =>
          button.addEventListener('click', async () => {
            const item = locals.find(record => record.auditId === button.dataset.startCorrection);
            if (!item || !isCurrent()) return;
            button.disabled = true;
            try {
              const userNow = await AUDIT_REMOTE.sessionUser();
              const accessNow = await AUDIT_REMOTE.getAccess({ forceRefresh: true });
              const source = await AUDIT_STORAGE.getAudit(item.auditId);
              if (!isCurrent() || !userNow || !accessNow?.canAudit || accessNow.offline ||
                  accessNow.userId !== userNow.id || item.ownerId !== userNow.id ||
                  source?.ownerId !== userNow.id ||
                  source?.environmentId !== item.environmentId ||
                  source?.status !== 'COMPLETED' || source?.syncState !== 'SYNCED')
                throw Error('A conta ou a auditoria original não está autorizada para retificação.');
              const reason = window.prompt(
                'Justifique a retificação (mínimo de 12 caracteres). O registro concluído será preservado; será criada uma nova auditoria sem copiar respostas ou fotos:');
              if (reason === null) return;
              const cleanReason = reason.trim();
              if (cleanReason.length < 12 || cleanReason.length > 500) {
                window.alert('A justificativa deve ter entre 12 e 500 caracteres.');
                return;
              }
              if (!window.confirm('Criar nova auditoria de retificação para esta sala? ' +
                'O registro concluído e as fotografias originais permanecerão inalterados. ' +
                'A nova coleta deverá ser preenchida e revisada integralmente.')) return;
              if (!isCurrent() || (await AUDIT_REMOTE.sessionUser())?.id !== userNow.id)
                throw Error('A sessão mudou. Nenhuma retificação foi iniciada.');
              await openAudit(mapId, { auditId: source.auditId, ownerId: userNow.id,
                reason: cleanReason, collectionScope: source.collectionScope });
            } catch (error) {
              window.alert('Retificação não iniciada: ' + (error.message || error));
            } finally {
              button.disabled = false;
            }
          }));
        content.querySelectorAll('[data-conflict-current], [data-conflict-attempt]').forEach(button =>
          button.addEventListener('click', () => {
            const current = Boolean(button.dataset.conflictCurrent);
            const id = current ? button.dataset.conflictCurrent : button.dataset.conflictAttempt;
            const entry = recoveries.conflicts.find(value => value.conflictId === id);
            const snapshot = current ? entry?.localSnapshot : entry?.remoteSnapshot;
            if (snapshot && isCurrent()) renderLocalAuditDetails(snapshot, mapId,
              current ? 'conflict-current' : 'conflict-attempt');
          }));
        content.querySelectorAll('[data-conflict-ack]').forEach(button =>
          button.addEventListener('click', async () => {
            const entry = recoveries.conflicts.find(item =>
              item.conflictId === button.dataset.conflictAck &&
              item.reason === 'LOCAL_CONCURRENT_EDIT' &&
              item.resolutionState === 'UNRESOLVED');
            if (!entry) return;
            button.disabled = true;
            try {
              const accessNow = await AUDIT_REMOTE.getAccess({ forceRefresh: navigator.onLine });
              const userNow = await AUDIT_REMOTE.sessionUser();
              const current = await AUDIT_STORAGE.getAudit(entry.sourceAuditId);
              const deviceNow = 'LOCAL:' + await AUDIT_STORAGE.getDeviceId();
              if (!accessNow?.canAudit || !userNow ||
                  accessNow.userId !== userNow.id ||
                  !current?.localConcurrentConflict ||
                  !(current.ownerId === userNow.id ||
                    (!current.ownerId && current.localOwnerKey === deviceNow)))
                throw Error('Esta conta não pode reconhecer o conflito desta auditoria.');
              if (!window.confirm(
                'Você conferiu as duas versões? O sistema MANTERÁ a versão já salva como principal. ' +
                'A tentativa da outra aba ficará no histórico para consulta, sem mesclagem automática. ' +
                'Depois, confira se precisa transcrever manualmente algum campo. Confirmar esta escolha?'))
                return;
              if ((await AUDIT_REMOTE.sessionUser())?.id !== userNow.id)
                throw Error('A conta mudou durante a confirmação.');
              const result = await AUDIT_STORAGE.acknowledgeLocalConflict(
                entry.sourceAuditId, current.mutationId ?? null);
              window.dispatchEvent(new Event('audit:local-updated'));
              window.alert(result.remainsBlocked
                ? 'Cópias preservadas. Ainda há outro conflito que impede edição e sincronização.'
                : 'Conflito reconhecido. A versão principal foi mantida. A tentativa da outra aba continua no histórico.');
              if (isCurrent()) await openHistory(mapId);
            } catch (error) {
              window.alert('Não foi possível reconhecer o conflito: ' + (error.message || error));
            } finally {
              button.disabled = false;
            }
          }));
        content.querySelectorAll('[data-recover-photos]').forEach(button =>
          button.addEventListener('click', async () => {
            if (!window.confirm('Recuperar as fotografias ausentes do Supabase? ' +
              'Os arquivos existentes neste dispositivo NÃO serão substituídos. ' +
              'O download pode consumir internet móvel.')) return;
            const selected = button.dataset.recoverPhotos;
            button.disabled = true;
            button.textContent = 'Validando fotografias…';
            try {
              const result = await AUDIT_REMOTE.recoverMissingEvidence(selected);
              window.alert('Recuperação: ' + result.recovered + ' fotografia(s) recuperada(s), ' +
                result.skipped + ' já existente(s), ' + result.errors.length +
                ' ocorrência(s) pendente(s).' +
                (result.errors.length ? '\n' + result.errors.slice(0, 3).join('\n') : ''));
              if (isCurrent()) await openHistory(mapId);
            } catch (error) {
              window.alert('Não foi possível recuperar as fotografias: ' + (error.message || error));
            } finally {
              button.disabled = false;
              button.textContent = 'Recuperar fotografias do Supabase';
            }
          }));
        content.querySelectorAll('[data-remote-details]').forEach(button =>
          button.addEventListener('click', async () => {
            button.disabled = true;
            button.textContent = 'Consultando Supabase…';
            try {
              const item = await AUDIT_REMOTE.getPrivateHistoryRecord(button.dataset.remoteDetails);
              if (isCurrent()) renderLocalAuditDetails(item, mapId, 'remote');
            } catch (error) {
              console.warn('[AuditHistory] Não foi possível abrir a versão do Supabase:', error);
              if (isCurrent()) {
                button.disabled = false;
                button.textContent = 'Tentar novamente';
                const notice = document.createElement('p');
                notice.className = 'audit-note';
                notice.textContent = `Não foi possível consultar o servidor: ${error.message || error}`;
                button.after(notice);
              }
            }
          }));
        content.querySelectorAll('[data-remote-resume]').forEach(button =>
          button.addEventListener('click', () => openAudit(mapId)));
        content.querySelectorAll('[data-resume]').forEach(button =>
          button.addEventListener('click', async () => {
            try {
              if (!(await AUDIT_REMOTE.getAccess())?.canAudit) {
                openAuthModal(); return;
              }
              const candidate = await AUDIT_STORAGE.getAudit(button.dataset.resume);
              if (!candidate || AUDIT_SYNC_CORE.isRecoveryAudit(candidate)) return;
              const identity = await AUDIT_REMOTE.ownerKey();
              const recordOwner = AUDIT_SYNC_CORE.ownerKey(candidate);
              if (recordOwner !== identity &&
                  !(candidate.ownerId == null && recordOwner === `LOCAL:${await AUDIT_STORAGE.getDeviceId()}`))
                throw new Error('O registro pertence a outra conta ou dispositivo.');
              if (!candidate.ownerId) {
                if (!window.confirm('Recuperar esta auditoria local na conta atual? Cancelar preserva o rascunho sem sincronizar.')) return;
                await AUDIT_REMOTE.approveLegacyAdoption(candidate);
              }
              await showActiveDraft(candidate, identity, access);
            } catch (error) {
              console.warn('[AuditHistory] Falha ao retomar auditoria:', error);
              window.alert(`Não foi possível retomar: ${error.message || error}`);
            }
          }));
      };

      renderHistory();
      if (AUDIT_REMOTE.configured && navigator.onLine && !access.offline) {
        // Apenas leitura, sem salvar no IndexedDB nem bloquear o histórico local.
        AUDIT_REMOTE.listPrivateHistory(target.environmentId).then(items => {
          renderHistory(items);
        }).catch(error => {
          console.warn('[AuditHistory] Consulta remota indisponível:', error);
          renderHistory([], error);
        });
      } else renderHistory([], new Error('Sem conexão para consultar o servidor.'));
    } catch (error) {
      if (!isCurrent()) return;
      console.error('[AuditHistory] Falha ao abrir o histórico:', error);
      content.innerHTML = `<div class="audit-empty"><h3>Histórico indisponível</h3><p>Não foi possível ler os registros autorizados. O armazenamento local não foi apagado.</p><p>${escapeHtml(error.message || error)}</p><button type="button" class="audit-secondary" data-history-retry>Tentar novamente</button></div>`;
      content.querySelector('[data-history-retry]')?.addEventListener('click', () => openHistory(mapId));
    }
  }

  async function showPublicAudit(auditId) {
    if (typeof centerModal !== 'undefined') centerModal.hidden = true;
    audit = null;
    editorUserId = null;
    openModal();
    title.textContent = 'Resultado público da auditoria';
    environmentLabel.textContent = 'Consultando resultado aprovado…';
    content.replaceChildren();
    const notice = document.createElement('p');
    notice.className = 'audit-note';
    notice.textContent = 'Carregando os dados públicos autorizados…';
    content.append(notice);
    try {
      const result = await AUDIT_REMOTE.getPublishedAudit(auditId);
      const target = AUDIT_DATA.getEnvironment(result.environmentId);
      environmentLabel.textContent = target
        ? `${target.blockName} · ${target.roomNumber ? 'Sala ' + target.roomNumber + ' · ' : ''}${target.name}`
        : result.environmentId;
      content.replaceChildren();
      const introduction = document.createElement('p');
      introduction.className = 'audit-note';
      introduction.textContent = 'Consulta pública, somente leitura. Dados pessoais, observações internas e fotografias privadas não são disponibilizados.';
      content.append(introduction);
      const completion = document.createElement('p');
      completion.textContent = `Auditoria concluída${result.completedAt ? ' em ' + new Date(result.completedAt).toLocaleDateString('pt-BR') : ''} · Não conformidades registradas: ${Number(result.summary?.nonConformityCount || 0)}`;
      content.append(completion);
      const groups = {
        lighting: ['Iluminação', { total: 'Total de lâmpadas', led: 'Lâmpadas LED',
          fluorescent: 'Lâmpadas fluorescentes', other: 'Outras lâmpadas',
          working: 'Em funcionamento', defective: 'Defeituosas',
          damagedFixtures: 'Luminárias danificadas', naturalLight: 'Luz natural' }],
        airConditioning: ['Ar-condicionado', { hasAC: 'Possui ar-condicionado', units: 'Unidades' }],
        equipment: ['Equipamentos e consumo', { computadores: 'Computadores', monitores: 'Monitores',
          impressoras: 'Impressoras', projetores: 'Projetores', tvs: 'Televisores',
          ventiladores: 'Ventiladores', bebedouros: 'Bebedouros',
          installedPower: 'Potência instalada', estimatedConsumption: 'Consumo estimado' }],
        waterWaste: ['Água e resíduos', { hasHydraulics: 'Instalação hidráulica', separation: 'Separação de resíduos' }],
        infrastructure: ['Infraestrutura', { paredes: 'Paredes', teto: 'Teto', piso: 'Piso',
          portas: 'Portas', janelas: 'Janelas', mobiliario: 'Mobiliário',
          conservacao_geral: 'Conservação geral' }],
        conditions: ['Condições ambientais', { naturalLight: 'Iluminação natural',
          ventilation: 'Ventilação', thermalComfort: 'Conforto térmico',
          noise: 'Ruído', temperature: 'Temperatura (°C)', noiseDb: 'Ruído (dB)',
          lux: 'Iluminância (lux)', source: 'Fonte dos dados' }]
      };
      let found = false;
      for (const [key, [label, fields]] of Object.entries(groups)) {
        const values = result.data?.[key];
        if (!values || typeof values !== 'object') continue;
        const present = Object.entries(fields).filter(([field]) =>
          values[field] !== undefined && values[field] !== null && values[field] !== '');
        if (!present.length) continue;
        found = true;
        const section = document.createElement('section');
        section.className = 'public-audit-section';
        const heading = document.createElement('h3');
        heading.textContent = label;
        section.append(heading);
        const list = document.createElement('dl');
        for (const [field, fieldLabel] of present) {
          const row = document.createElement('div');
          row.className = 'public-audit-field';
          const dt = document.createElement('dt');
          dt.textContent = fieldLabel;
          const dd = document.createElement('dd');
          const value = values[field];
          dd.textContent = typeof value === 'boolean' ? (value ? 'Sim' : 'Não')
            : typeof value === 'object' ? JSON.stringify(value) : String(value);
          row.append(dt, dd);
          list.append(row);
        }
        section.append(list);
        content.append(section);
      }
      if (!found) {
        const empty = document.createElement('p');
        empty.textContent = 'Não há indicadores ambientais liberados nesta publicação.';
        content.append(empty);
      }
    } catch (error) {
      environmentLabel.textContent = 'Consulta pública';
      content.replaceChildren();
      notice.textContent = `Não foi possível abrir os resultados publicados: ${error.message || error}`;
      content.append(notice);
    }
  }

  async function showBlockEnvironments(item) {
    if (item.kind !== 'block') return;
    const initialUserId = currentSessionUserId;
    const initialGeneration = authGeneration;
    const panel = document.querySelector('.details-content');
    if (!panel) return;
    const section = document.createElement('section');
    section.className = 'block-environment-list';
    if (item.auditPending) {
      section.innerHTML = '<h3>Auditoria ambiental</h3><p>O levantamento do Bloco K ainda está incompleto. Nenhum ambiente foi habilitado para coleta nesta etapa.</p>';
    } else {
      const environments = AUDIT_DATA.environments.filter(environment => environment.blockId === item.id);
      let access = null;
      try { access = await AUDIT_REMOTE.getAccess(); } catch (_error) { /* Visita pública. */ }
      const canAudit = Boolean(access?.canAudit);
      const owner = canAudit ? await AUDIT_REMOTE.ownerKey() : null;
      let occupancy = [];
      if (canAudit && navigator.onLine && AUDIT_REMOTE.configured) {
        try { occupancy = await AUDIT_REMOTE.listActiveOccupancy(); }
        catch (error) { console.warn('[AuditOccupancy] Ocupação não disponível:', error); }
      }
      const occupiedByEnvironment = new Map(occupancy.map(slot => [slot.environment_id, slot]));
      const rows = await Promise.all(environments.map(async target => {
        if (!canAudit) return `<button type="button" data-map-id="${target.mapId}"><span>${target.roomNumber ? `Sala ${target.roomNumber} — ` : ''}${escapeHtml(target.name)}</span><small>Consultar resultados publicados</small></button>`;
        const records = (await AUDIT_STORAGE.listByEnvironment(target.environmentId))
          .filter(record => !AUDIT_SYNC_CORE.isRecoveryAudit(record) && (access.admin || AUDIT_SYNC_CORE.ownerKey(record) === owner));
        const active = await AUDIT_STORAGE.findActive(target.environmentId, owner);
        const last = records[0];
        const occupied = occupiedByEnvironment.get(target.environmentId);
        const ownerIsCurrent = active?.auditId === occupied?.audit_id && active?.ownerId === owner;
        const situation = occupied
          ? ownerIsCurrent
            ? 'Em andamento · continuar'
            : `Em andamento · Responsável: ${occupied.responsible_name || 'Auditor responsável'}`
          : active ? 'Em andamento · rascunho local'
            : last ? `Última: ${statusLabel(last.status)}` : 'Não auditado';
        return `<button type="button" data-map-id="${target.mapId}"><span>${target.roomNumber ? `Sala ${target.roomNumber} — ` : ''}${escapeHtml(target.name)}</span><small>${escapeHtml(situation)}</small></button>`;
      }));
      section.innerHTML = `<h3>Ambientes</h3>${rows.join('')}`;
      section.querySelectorAll('[data-map-id]').forEach(button => button.addEventListener('click',
        () => canAudit ? openAudit(button.dataset.mapId) : openHistory(button.dataset.mapId)));
    }
    // Uma resposta antiga de ocupação pode conter nomes de outro auditor.
    // Nunca inseri-la no DOM após logout, revogação ou troca de conta.
    if (initialGeneration !== authGeneration ||
        initialUserId !== currentSessionUserId) return;
    panel.insertBefore(section, panel.querySelector('.details-actions'));
  }

  function openModal() {
    previouslyFocusedElement = document.activeElement;
    modal.hidden = false;
    document.body.classList.add('audit-open');
    requestAnimationFrame(() => modal.querySelector('.audit-close')?.focus());
  }

  async function closeModal() {
    clearTimeout(saveTimer);
    if (audit) {
      try {
        if (content.querySelector('#auditForm') && captureForm() === false) {
          window.alert('Há um campo numérico inválido. Corrija-o antes de fechar a auditoria.');
          return;
        }
        await evidenceSaveFinished;
        // Uma edição pode chegar durante uma gravação assíncrona. Repetir
        // até que o formulário esteja efetivamente persistido.
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const result = await saveNow({ scheduleRemote: false });
          if (!isDirty && !result?.superseded) break;
        }
        if (isDirty) throw new Error('O formulário ainda possui alterações pendentes. Tente fechar novamente.');
        clearTimeout(saveTimer);
      } catch (error) {
        showLocalSaveError(error);
        return; // Não fechar com mudanças ainda não gravadas.
      }
      if (AUDIT_REMOTE.configured && navigator.onLine) AUDIT_REMOTE.flushSync(audit.auditId).catch(error => console.warn('[AuditRemote]', error));
    }
    ++historyRequestId;
    modal.hidden = true;
    if (typeof authModal === 'undefined' || authModal.hidden) {
      if (typeof centerModal === 'undefined' || centerModal.hidden)
        document.body.classList.remove('audit-open');
    }
    previouslyFocusedElement?.focus?.();
  }

  function renderStep() {
    if (audit?.auditId && localEditingBlockedId === audit.auditId) return;
    const step = AUDIT_DATA.stepsFor(audit)[stepIndex];
    title.textContent = step.title;
    environmentLabel.textContent = `${environment.blockName} · ${environment.roomNumber ? `Sala ${environment.roomNumber} — ` : ''}${environment.name}`;
    const progress = Math.round(((stepIndex + 1) / AUDIT_DATA.stepsFor(audit).length) * 100);
    const reviewedCount = AUDIT_VALIDATION.requiredStepsFor(audit).filter(id =>
      audit.reviewedSteps?.[id] === true).length;
    const sectionChecklist = AUDIT_VALIDATION.requiredStepsFor(audit).includes(step.id)
      ? `<label class="audit-review-confirm full">
          <input data-review-confirm type="checkbox" ${audit.reviewedSteps?.[step.id] ? 'checked' : ''}>
          <span>Revisei esta etapa e registrei os dados disponíveis. Se não foi possível avaliar, explique em Observações.</span>
        </label>`
      : '';
    content.innerHTML = `
      <div class="audit-progress"><div style="width:${progress}%"></div></div>
      <p class="audit-step-count">Etapa ${stepIndex + 1} de ${AUDIT_DATA.stepsFor(audit).length} · ${progress}%</p>
      ${stepIndex === 0 && !AUDIT_SYNC_CORE.hasCollectedAnswers(audit)
        ? '<p class="audit-note">Ainda não há respostas de coleta neste rascunho. A data e a hora podem ter sido preenchidas automaticamente. Se você já preencheu dados em outra ocasião, consulte o histórico antes de continuar.</p>'
        : ''}
      <p class="audit-note">Situação: ${escapeHtml(statusLabel(audit.status))} · ${escapeHtml(syncLabel(audit.syncState))} · ${reviewedCount} de ${AUDIT_VALIDATION.requiredStepsFor(audit).length} etapas revisadas. Salvar ou sincronizar não conclui a auditoria.</p>
      ${audit.correctionOfAuditId
        ? `<p class="audit-note"><strong>Retificação vinculada:</strong> ${escapeHtml(audit.correctionOfAuditId)}. A auditoria original permanece preservada.</p>`
        : ''}
      <form id="auditForm" class="audit-form">${stepMarkup(step.id)}${sectionChecklist}</form>
      <nav class="audit-nav">
        <button type="button" class="audit-secondary" data-prev ${stepIndex === 0 ? 'disabled' : ''}>Voltar</button>
        ${stepIndex === AUDIT_DATA.stepsFor(audit).length - 1
          ? `<button type="button" class="audit-primary" data-complete>${AUDIT_VALIDATION.isLighting(audit) ? 'Concluir coleta' : 'Concluir auditoria'}</button>`
          : '<button type="button" class="audit-primary" data-next>Avançar</button>'}
      </nav>`;
    hydrateForm();
    if (audit?.collaborationEditorId) {
      const photo = content.querySelector('[data-evidence]');
      if (photo) {
        photo.disabled = true;
        photo.title = 'Fotografias de participantes serão liberadas após a validação da sincronização compartilhada de evidências.';
        const note = document.createElement('p');
        note.className = 'audit-note';
        note.textContent = 'Participação compartilhada: você pode editar os dados, mas novas fotografias devem ser adicionadas pelo responsável original.';
        photo.closest('label')?.after(note);
      }
    }
    const form = content.querySelector('#auditForm');
    const saveUserInput = event => {
      const confirmation = form.querySelector('[data-review-confirm]');
      // Qualquer edição posterior exige nova conferência da etapa.
      if (confirmation && event.target !== confirmation) confirmation.checked = false;
      captureForm();
    };
    form.addEventListener('input', saveUserInput);
    form.addEventListener('change', saveUserInput);
    content.querySelector('[data-prev]')?.addEventListener('click', () => navigate(-1));
    content.querySelector('[data-next]')?.addEventListener('click', () => navigate(1));
    content.querySelector('[data-complete]')?.addEventListener('click', completeAudit);
    content.querySelector('[data-add-nc]')?.addEventListener('click', addNonConformity);
    content.querySelector('[data-evidence]')?.addEventListener('change', storeEvidence);
    toggleConditionalFields();
  }

  const measuredFields = new Set(['temperature', 'noiseDb', 'lux', 'installedPower', 'estimatedConsumption']);
  const measurementLimits = Object.freeze({
    temperature: ' min="-50" max="70"',
    noiseDb: ' min="0" max="200"',
    lux: ' min="0" max="200000"'
  });

  function field(name, label, type = 'text', options = '') {
    if (type === 'select') {
      return `<label><span>${label}</span><select name="${name}"><option value="">Selecione</option>${options}</select></label>`;
    }
    if (type === 'textarea') {
      return `<label class="full"><span>${label}</span><textarea name="${name}" rows="3"></textarea></label>`;
    }

    let numeric = '';
    if (type === 'number') {
      numeric = measuredFields.has(name)
        ? ` step="any"${measurementLimits[name] || ' min="0"'} inputmode="decimal"`
        : ' step="1" min="0" inputmode="numeric"';
    }

    return `<label><span>${label}</span><input name="${name}" type="${type}"${numeric} /></label>`;
  }

  const yesNoNa = '<option>Sim</option><option>Não</option><option>N/A</option>';
  const conditionOptions = '<option>Adequado</option><option>Atenção</option><option>Não avaliado</option>';

  function stepMarkup(id) {
    const info = audit.data.identification || {};
    if (AUDIT_VALIDATION.isLighting(audit)) {
      if (id === 'identification') return `<div class="audit-context"><strong>${escapeHtml(environment.environmentId)}</strong><span>${escapeHtml(environment.blockName)} · ${escapeHtml(environment.name)}</span></div>
        <p class="audit-note">Coleta rápida de iluminação. Os demais temas não serão avaliados neste registro.</p>
        ${field('date', 'Data da coleta', 'date')}${field('startTime', 'Hora de início', 'time')}${field('inspector', 'Auditor(a) responsável *')}`;
      if (id === 'lighting') return `<p class="audit-note">Conte as lâmpadas instaladas. Use zero somente quando conferido. Deixe o que não souber em branco e explique em Observações.</p>
        ${field('total', 'Total de lâmpadas *', 'number')}${field('led', 'LED', 'number')}${field('fluorescent', 'Fluorescentes', 'number')}${field('other', 'Outras', 'number')}${field('working', 'Funcionando', 'number')}${field('defective', 'Defeituosas', 'number')}${field('naturalLight', 'Iluminação natural (opcional)', 'select', conditionOptions)}${field('notes', 'Observações', 'textarea')}`;
      if (id === 'review') {
        const lighting = audit.data.lighting || {};
        const display = value => escapeHtml(value === '' || value == null ? 'Não informado' : value);
        return `<div class="audit-review"><h3>Conferir coleta de iluminação</h3>
          <p><strong>Ambiente:</strong> ${escapeHtml(environment.environmentId)}</p><p><strong>Auditor(a):</strong> ${display(info.inspector)}</p>
          <p><strong>Total:</strong> ${display(lighting.total)} · <strong>LED:</strong> ${display(lighting.led)} · <strong>Fluorescentes:</strong> ${display(lighting.fluorescent)} · <strong>Outras:</strong> ${display(lighting.other)}</p>
          <p><strong>Funcionando:</strong> ${display(lighting.working)} · <strong>Defeituosas:</strong> ${display(lighting.defective)}</p>
          <p><strong>Iluminação natural:</strong> ${display(lighting.naturalLight)}</p><p><strong>Observações:</strong> ${display(lighting.notes)}</p>
          <p><strong>Evidências:</strong> ${audit.evidenceIds.length}</p>
          ${audit.correctionOfAuditId ? `<p><strong>Retificação:</strong> ${escapeHtml(audit.correctionOfAuditId)} · ${escapeHtml(audit.correctionReason || '')}</p>` : ''}
          <p>Somente iluminação foi avaliada. A conclusão não publica automaticamente nem confirma o envio ao servidor.</p></div>
          <label class="full"><span>Fotografia (opcional)</span><input data-evidence type="file" accept="image/jpeg,image/png,image/webp,image/heic" capture="environment" /></label>
          <p class="audit-note">A foto é salva primeiro neste dispositivo.</p>${field('conclusion', 'Conclusão ou observação final (opcional)', 'textarea')}`;
      }
    }
    const sections = {
      identification: `<div class="audit-context"><strong>${escapeHtml(environment.environmentId)}</strong><span>${escapeHtml(environment.blockName)} · ${escapeHtml(environment.name)}</span></div>
        ${field('date', 'Data da auditoria', 'date')}${field('startTime', 'Hora de início', 'time')}${field('inspector', 'Auditor(a) responsável *')}${field('responsible', 'Responsável/acompanhante')}${field('sector', 'Setor')}${field('capacity', 'Capacidade do ambiente', 'number')}${field('notes', 'Observações de identificação', 'textarea')}`,
      lighting: `${field('total', 'Quantidade total de lâmpadas', 'number')}${field('led', 'LED', 'number')}${field('fluorescent', 'Fluorescentes', 'number')}${field('other', 'Outras', 'number')}${field('powerKnown', 'Potência conhecida?', 'select', yesNoNa)}${field('working', 'Em funcionamento', 'number')}${field('defective', 'Defeituosas', 'number')}${field('damagedFixtures', 'Luminárias danificadas', 'number')}${field('naturalLight', 'Iluminação natural', 'select', conditionOptions)}${field('notes', 'Observações', 'textarea')}`,
      airConditioning: `${field('hasAC', 'Há ar-condicionado?', 'select', yesNoNa)}<div data-conditional="hasAC:Sim">${field('units', 'Quantidade de unidades', 'number')}${field('details', 'Marca, modelo, tipo, BTU/h, potência, inverter/eficiência, estado, funcionamento e uso médio', 'textarea')}${field('issues', 'Gotejamento, ruído, sujeira ou defeitos observados', 'textarea')}</div>${field('notes', 'Observações', 'textarea')}`,
      equipment: `${['Computadores','Monitores','Impressoras','Projetores','TVs','Ventiladores','Bebedouros'].map(label => field(slugName(label), label, 'number')).join('')}${field('otherEquipment', 'Outros equipamentos: quantidade, potência, uso e estado', 'textarea')}${field('installedPower', 'Potência instalada estimada (W)', 'number')}${field('estimatedConsumption', 'Consumo energético estimado (kWh/mês)', 'number')}${field('calculationBasis', 'Fonte e memória do cálculo/estimativa', 'textarea')}${field('notes', 'Observações', 'textarea')}`,
      waterWaste: `${field('hasHydraulics', 'Há instalação hidráulica?', 'select', yesNoNa)}<div data-conditional="hasHydraulics:Sim">${field('hydraulicItems', 'Torneiras, pias, vasos, mictórios, chuveiros, bebedouros e outros', 'textarea')}${field('waterIssues', 'Vazamento, gotejamento, descarga, infiltração ou água parada', 'textarea')}</div>${field('bins', 'Lixeiras: quantidade, tipo, identificação e estado', 'textarea')}${field('separation', 'Há separação de resíduos?', 'select', yesNoNa)}${field('wasteTypes', 'Tipos observados e destinação conhecida', 'textarea')}${field('notes', 'Observações', 'textarea')}`,
      conditions: `${field('naturalLight', 'Iluminação natural', 'select', conditionOptions)}${field('ventilation', 'Ventilação', 'select', conditionOptions)}${field('thermalComfort', 'Conforto térmico (avaliação subjetiva)', 'select', conditionOptions)}${field('noise', 'Ruído (avaliação subjetiva)', 'select', conditionOptions)}${field('temperature', 'Temperatura medida (°C)', 'number')}${field('noiseDb', 'Ruído medido (dB)', 'number')}${field('lux', 'Iluminância medida (lux)', 'number')}${field('source', 'Fonte da informação', 'select', AUDIT_DATA.INFORMATION_SOURCES.map(v => `<option value="${v}">${v}</option>`).join(''))}${field('notes', 'Observações', 'textarea')}`,
      infrastructure: `${['Paredes','Teto','Piso','Portas','Janelas','Mobiliário','Conservação geral'].map(label => field(slugName(label), label, 'select', conditionOptions)).join('')}${field('problems', 'Infiltração, umidade, mofo aparente, trincas aparentes, danos ou materiais acumulados', 'textarea')}${field('accessibility', 'Observação preliminar de acessibilidade', 'textarea')}${field('notes', 'Observações', 'textarea')}`,
      nonConformities: `<div id="ncList">${renderNonConformities()}</div>
        ${field('ncCategory', 'Categoria', 'select', AUDIT_DATA.NON_CONFORMITY_CATEGORIES.map(value => `<option value="${value}">${value}</option>`).join(''))}
        ${field('ncPriority', 'Prioridade', 'select', AUDIT_DATA.PRIORITIES.map(value => `<option value="${value}">${value}</option>`).join(''))}
        ${field('ncDescription', 'Descrição', 'textarea')}${field('ncLocation', 'Localização específica')}
        ${field('ncRecommendation', 'Recomendação', 'textarea')}${field('ncDeadline', 'Prazo sugerido', 'date')}
        <button class="audit-add" type="button" data-add-nc>+ Registrar não conformidade</button>
        <label class="full"><span>Adicionar evidência (arquivo ou câmera)</span><input data-evidence type="file" accept="image/jpeg,image/png,image/webp,image/heic" capture="environment" /></label><p class="audit-note">A evidência é salva primeiro neste dispositivo e enviada ao armazenamento privado somente após confirmação do Supabase.</p>`,
      review: `<div class="audit-review"><h3>Revise antes de concluir</h3><p><strong>Ambiente:</strong> ${escapeHtml(environment.environmentId)}</p>
        ${audit.correctionOfAuditId ? `<p><strong>Retificação:</strong> registro anterior ${escapeHtml(audit.correctionOfAuditId)} · Motivo: ${escapeHtml(audit.correctionReason || '')}</p>` : ''}<p><strong>Auditor(a):</strong> ${escapeHtml(info.inspector || 'Não informado')}</p><p><strong>Não conformidades:</strong> ${audit.nonConformities.length}</p><p><strong>Evidências:</strong> ${audit.evidenceIds.length}</p><p>A conclusão preserva este registro no histórico. Não há classificação automática nesta etapa.</p></div>${field('conclusion', 'Conclusão geral', 'textarea')}`
    };
    return sections[id];
  }

  function slugName(value) { return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_'); }

  function captureForm() {
    if (!audit || localEditingBlockedId === audit.auditId ||
        audit.status === AUDIT_DATA.STATUS.COMPLETED) return true;
    const form = content.querySelector('#auditForm');
    if (!form) return true;
    // Um input[type=number] com texto impossível pode virar string vazia
    // no FormData. Nunca apagar uma medição anterior silenciosamente.
    const badNumber = [...form.querySelectorAll('input[type="number"]')]
      .find(control => control.validity?.badInput);
    if (badNumber) {
      isDirty = true;
      saveState.textContent = '⚠ Número inválido em ' +
        (badNumber.closest('label')?.querySelector('span')?.textContent || badNumber.name) +
        '. Corrija antes de sair desta etapa.';
      return false;
    }
    const stepId = AUDIT_DATA.stepsFor(audit)[stepIndex].id;
    const previous = audit.data[stepId] || {};
    const values = Object.fromEntries(new FormData(form).entries());
    const next = { ...previous, ...values };
    const reviewCheckbox = form.querySelector('[data-review-confirm]');
    const reviewed = reviewCheckbox?.checked === true;
    const wasReviewed = audit.reviewedSteps?.[stepId] === true;
    // Eventos input/change e fechamento não precisam criar nova mutação
    // quando o conteúdo permanece igual. Isso reduz escritas IndexedDB e
    // requisições Supabase em aparelhos com pouca memória.
    if (JSON.stringify(previous) === JSON.stringify(next) &&
        (!reviewCheckbox || reviewed === wasReviewed)) {
      toggleConditionalFields();
      return true;
    }
    audit.data[stepId] = next;
    if (reviewCheckbox) {
      audit.reviewedSteps ||= {};
      audit.reviewedSteps[stepId] = reviewed;
    }
    markDirty();
    toggleConditionalFields();
    scheduleSave();
    return true;
  }

  function hydrateForm() {
    const values = audit.data[AUDIT_DATA.stepsFor(audit)[stepIndex].id] || {};
    Object.entries(values).forEach(([name, value]) => {
      const element = content.querySelector(`[name="${CSS.escape(name)}"]`);
      if (element) element.value = value;
    });
  }

  function toggleConditionalFields() {
    content.querySelectorAll('[data-conditional]').forEach(section => {
      const [name, expected] = section.dataset.conditional.split(':');
      section.hidden = content.querySelector(`[name="${name}"]`)?.value !== expected;
    });
  }

  function navigate(delta) {
    if (!audit || localEditingBlockedId === audit.auditId) return;
    if (captureForm() === false) {
      window.alert('Há um campo numérico inválido. Corrija-o antes de avançar.');
      return;
    }
    // O rascunho continua salvo com erros para não perder o trabalho.
    // Ao avançar, pedir correção de valores impossíveis ou incoerentes.
    if (delta > 0) {
      const step = AUDIT_DATA.stepsFor(audit)[stepIndex].id;
      const issues = AUDIT_VALIDATION.sectionErrors(step, audit.data?.[step]);
      if (issues.length) {
        saveState.textContent = '⚠ Confira os valores: ' + issues[0].message;
        const field = issues[0].field && content.querySelector('#auditForm')
          ?.querySelector(`[name="${issues[0].field}"]`);
        field?.focus?.();
        window.alert('Os dados continuam salvos como rascunho. Corrija antes de avançar:\n\n' +
          issues.slice(0, 5).map(item => '• ' + item.message).join('\n'));
        return;
      }
    }
    const nextStep = Math.max(0, Math.min(AUDIT_DATA.stepsFor(audit).length - 1, stepIndex + delta));
    if (nextStep === stepIndex) return;
    stepIndex = nextStep;
    audit.currentStep = nextStep;
    // Mudar de etapa cria uma nova mutação mesmo se uma gravação anterior
    // ainda está em andamento, impedindo confirmação remota de etapa antiga.
    markDirty();
    scheduleSave(true);
    renderStep();
  }

  function renderNonConformities() {
    if (!audit.nonConformities.length) return '<p class="audit-note">Nenhuma não conformidade registrada.</p>';
    return audit.nonConformities.map((item, index) => `<article class="nc-card"><strong>Não conformidade ${index + 1}</strong><span>${escapeHtml(item.category)} · ${escapeHtml(item.priority)}</span><p>${escapeHtml(item.description || 'Sem descrição')}</p></article>`).join('');
  }

  function addNonConformity() {
    const category = content.querySelector('[name="ncCategory"]')?.value;
    if (!AUDIT_DATA.NON_CONFORMITY_CATEGORIES.includes(category)) return;
    const description = content.querySelector('[name="ncDescription"]')?.value.trim() || '';
    if (!description) {
      window.alert('Descreva a não conformidade antes de registrá-la.');
      content.querySelector('[name="ncDescription"]')?.focus();
      return;
    }
    const priority = content.querySelector('[name="ncPriority"]')?.value;
    if (!AUDIT_DATA.PRIORITIES.includes(priority)) return;
    const deadline = content.querySelector('[name="ncDeadline"]')?.value || '';
    if (deadline && !AUDIT_VALIDATION.validLocalDate(deadline)) {
      window.alert('Informe um prazo sugerido válido ou deixe o campo em branco.');
      content.querySelector('[name="ncDeadline"]')?.focus();
      return;
    }
    audit.nonConformities.push({
      nonConformityId: uid('NC'), category, description,
      location: content.querySelector('[name="ncLocation"]')?.value.trim() || '',
      recommendation: content.querySelector('[name="ncRecommendation"]')?.value.trim() || '',
      priority,
      suggestedDeadline: deadline,
      status: 'OPEN', evidenceIds: []
    });
    // Os campos são apenas um formulário temporário de inclusão. Não
    // reidratar a descrição anterior nem perder a inclusão no autosave.
    audit.data.nonConformities = {};
    audit.reviewedSteps ||= {};
    audit.reviewedSteps.nonConformities = false;
    markDirty();
    scheduleSave(true);
    renderStep();
  }

  async function storeEvidence(event) {
    if (evidenceWriteActive) {
      window.alert('Aguarde a confirmação da fotografia anterior antes de selecionar outra.');
      event.target.value = '';
      return;
    }
    if (audit?.collaborationEditorId) {
      window.alert('A inclusão de novas evidências está restrita ao responsável original por enquanto.');
      event.target.value = '';
      return;
    }
    const file = event.target.files?.[0];
    if (!file) return;
    const targetAuditId = audit?.auditId;
    if (!targetAuditId || audit.status === AUDIT_DATA.STATUS.COMPLETED ||
        localEditingBlockedId === targetAuditId) {
      window.alert('A auditoria está concluída ou aguardando revisão de conflito. Nenhuma fotografia foi alterada.');
      event.target.value = '';
      return;
    }
    if (!file.size || file.size > 10 * 1024 * 1024) {
      window.alert('A fotografia precisa ter dados e, no máximo, 10 MB. Nenhum arquivo foi anexado.');
      event.target.value = '';
      return;
    }
    const evidenceId = uid('EVIDENCE');
    let linkedInEditor = false;
    let committed = false;
    evidenceWriteActive = true;
    let releaseEvidenceSave;
    evidenceSaveFinished = new Promise(resolve => { releaseEvidenceSave = resolve; });
    try {
      // Capturar os campos antes de incluir a fotografia: o mesmo snapshot
      // deve conter respostas, ID da foto e seus bytes.
      if (content.querySelector('#auditForm') && captureForm() === false)
        throw new Error('Corrija o valor numérico inválido antes de anexar a fotografia.');
      clearTimeout(saveTimer);
      // Uma mutação anterior na mesma aba deve terminar primeiro; jamais
      // ignorar falha anterior para afirmar que a fotografia foi salva.
      await localSaveQueue;
      if (!audit || audit.auditId !== targetAuditId ||
          localEditingBlockedId === targetAuditId ||
          audit.status === AUDIT_DATA.STATUS.COMPLETED) {
        throw new Error('O ambiente ou a versão da auditoria mudou durante a fotografia. Nenhuma confirmação foi emitida.');
      }
      audit.evidenceIds ||= [];
      if (audit.evidenceIds.includes(evidenceId)) throw Error('ID de evidência duplicado.');
      audit.evidenceIds.push(evidenceId);
      linkedInEditor = true;
      audit.reviewedSteps ||= {};
      if (!AUDIT_VALIDATION.isLighting(audit)) audit.reviewedSteps.nonConformities = false;
      markDirty();
      audit.updatedAt = now();
      audit.currentStep = stepIndex;
      const snapshot = structuredClone(audit);
      const generation = editGeneration;
      const evidence = {
        evidenceId, auditId: targetAuditId, nonConformityId: null,
        description: file.name, mimeType: file.type, size: file.size,
        createdAt: now(), blob: file,
        syncState: AUDIT_REMOTE.configured ? 'PENDING' : 'LOCAL_ONLY', syncError: null
      };
      // Índice, respostas e bytes são persistidos em UMA transação IndexedDB.
      const operation = localSaveQueue.catch(() => {}).then(async () => {
        const saved = await AUDIT_STORAGE.saveEvidenceWithAudit(snapshot, evidence, {
          expectedMutationId: persistedMutations.get(targetAuditId) ?? null
        });
        persistedMutations.set(targetAuditId, saved.mutationId ?? null);
        return saved;
      });
      localSaveQueue = operation;
      await operation;
      committed = true;
      window.dispatchEvent(new Event('audit:local-updated'));
      if (!audit || audit.auditId !== targetAuditId) return;
      if (editGeneration !== generation) {
        // Edição durante a gravação: continuar salvando a versão mais nova.
        scheduleSave();
        saveState.textContent = '✓ Fotografia e vínculo salvos · aguardando outros campos';
      } else {
        isDirty = false;
        saveState.textContent = '✓ Fotografia e vínculo confirmados no dispositivo';
      }
      if (AUDIT_REMOTE.configured && navigator.onLine) {
        AUDIT_REMOTE.scheduleSync(snapshot).catch(error =>
          console.warn('[AuditRemote] Sincronização de fotografia pendente:', error));
      }
    } catch (error) {
      if (linkedInEditor && !committed && error?.code !== 'LOCAL_CONCURRENT_EDIT' &&
          audit?.auditId === targetAuditId) {
        // Se o IndexedDB abortou, NENHUM blob foi gravado. Remover apenas
        // o ID provisório para não criar uma referência fantasma no autosave.
        audit.evidenceIds = (audit.evidenceIds || []).filter(id => id !== evidenceId);
        markDirty();
        clearTimeout(saveTimer);
      }
      if (error?.code === 'LOCAL_CONCURRENT_EDIT' &&
          audit?.auditId === targetAuditId) {
        try { await protectConcurrentEditor(error, audit); }
        catch (preserveError) {
          error = Object.assign(new Error(
            'A revisão da fotografia não foi confirmada. Mantenha a tela aberta e não limpe os dados do navegador.'
          ), { cause: preserveError });
        }
      }
      showLocalSaveError(error);
      window.alert('A fotografia não foi confirmada junto da auditoria. ' +
        (error?.code === 'LOCAL_CONCURRENT_EDIT'
          ? 'A fotografia ficou preservada em conflito. Confira o histórico antes de continuar.'
          : 'Não feche o navegador até verificar a cópia local e tentar novamente.'));
    } finally {
      evidenceWriteActive = false;
      releaseEvidenceSave();
      event.target.value = '';
    }
  }

  function showLocalSaveError(error) {
    if (error?.code === 'LOCAL_CONCURRENT_EDIT') {
      saveState.textContent = '⚠ EDIÇÃO EM OUTRA ABA: as duas versões foram guardadas para revisão. Nenhum dado de outra aba foi sobrescrito. Feche esta tela e consulte os conflitos no Centro de Auditorias.';
      if (audit?.auditId && localConflictAlertedFor !== audit.auditId) {
        localConflictAlertedFor = audit.auditId;
        window.alert('Outra aba alterou esta auditoria. A cópia desta tentativa e a versão mais recente foram preservadas no dispositivo. Não continue editando: feche o formulário e consulte o conflito no Centro de Auditorias.');
      }
    } else {
      saveState.textContent = `⚠ Falha ao salvar no dispositivo: ${error?.message || 'verifique o armazenamento e tente novamente'}`;
    }
    console.error('[AuditLocalSave]', error);
  }

  async function protectConcurrentEditor(error, attemptedSnapshot = audit) {
    if (error?.code !== 'LOCAL_CONCURRENT_EDIT' || !audit ||
        audit.auditId !== attemptedSnapshot?.auditId) return false;
    const conflict = await AUDIT_STORAGE.getConflict(error.conflictId);
    if (!conflict) throw Error('A cópia local de conflito não foi encontrada.');
    // Se houve digitação após o snapshot da transação, preservar a versão
    // MAIS RECENTE antes de fechar os controles.
    conflict.remoteSnapshot = structuredClone(attemptedSnapshot);
    await AUDIT_STORAGE.saveConflict(conflict);
    isDirty = false;
    clearTimeout(saveTimer);
    localEditingBlockedId = audit.auditId;
    content.innerHTML = '<div class="audit-empty"><h3>Edição simultânea identificada</h3>' +
      '<p>Outra aba salvou esta auditoria. A versão já existente e a tentativa desta aba foram preservadas como conflito, sem sobrescrever respostas.</p>' +
      '<p>Feche este formulário e consulte o conflito no Centro de Auditorias antes de continuar.</p></div>';
    window.dispatchEvent(new Event('audit:local-updated'));
    return true;
  }

  function scheduleSave(immediate = false) {
    clearTimeout(saveTimer);
    saveState.textContent = 'Salvando…';
    if (immediate) return saveNow().catch(error => {
      showLocalSaveError(error);
      return { error };
    });
    saveTimer = setTimeout(() => {
      saveNow().catch(showLocalSaveError);
    }, 350);
  }

  async function saveNow({ scheduleRemote = true } = {}) {
    if (!audit || audit.status === AUDIT_DATA.STATUS.COMPLETED) return;
    if (!isDirty) {
      await localSaveQueue;
      return { skipped: true };
    }
    audit.updatedAt = now();
    audit.currentStep = stepIndex;
    // Guarde uma cópia e nunca confirme um salvamento antigo se o usuário
    // continuar digitando enquanto o IndexedDB trabalha.
    const snapshot = structuredClone(audit);
    const savedGeneration = editGeneration;
    // Serializa gravações iniciadas em rápida sequência. Assim, uma escrita
    // antiga não pode terminar depois da escrita mais recente.
    const transaction = localSaveQueue.catch(() => {}).then(async () => {
      const saved = await AUDIT_STORAGE.saveAudit(snapshot, {
        enforceActiveUniqueness: true,
        expectedMutationId: persistedMutations.get(snapshot.auditId) ?? null
      });
      persistedMutations.set(snapshot.auditId, saved.mutationId ?? snapshot.mutationId ?? null);
      return saved;
    });
    localSaveQueue = transaction;
    savingWrites += 1;
    try {
      await transaction;
    } catch (error) {
      if (error?.code === 'LOCAL_CONCURRENT_EDIT' && audit?.auditId === snapshot.auditId) {
        try {
          await protectConcurrentEditor(error, audit);
        } catch (preservationError) {
          error = Object.assign(new Error(
            'Não foi possível confirmar a cópia atualizada do conflito. Mantenha esta tela aberta até fazer uma cópia segura.'),
            { cause: preservationError });
        }
      }
      throw error;
    } finally {
      savingWrites -= 1;
    }
    if (!audit || audit.auditId !== snapshot.auditId) return { superseded: true };
    if (editGeneration !== savedGeneration) {
      scheduleSave();
      return { superseded: true };
    }
    isDirty = false;
    window.dispatchEvent(new Event('audit:local-updated'));
    saveState.textContent = AUDIT_REMOTE.configured
      ? (navigator.onLine ? '✓ Salvo localmente · aguardando sincronização' : '✓ Salvo localmente · aguardando internet')
      : '✓ Salvo localmente · Supabase não configurado';
    if (scheduleRemote && AUDIT_REMOTE.configured && navigator.onLine) {
      const scheduledAuditId = snapshot.auditId;
      AUDIT_REMOTE.scheduleSync(snapshot).then(result => {
        // Uma resposta do servidor pode chegar depois de outra edição.
        // Nunca substituir o formulário atual por uma revisão antiga.
        if (!audit || audit.auditId !== scheduledAuditId || editGeneration !== savedGeneration) return;
        if (result?.synced && result.audit?.auditId === scheduledAuditId) {
          audit = result.audit;
          persistedMutations.set(audit.auditId, audit.mutationId ?? null);
          saveState.textContent = `✓ Sincronizado com o Supabase · ${new Date(audit.lastSyncedAt).toLocaleTimeString('pt-BR')}`;
        } else if (result?.evidence && result.audit?.auditId === scheduledAuditId) {
          saveState.textContent = `⚠ Dados salvos · evidências: ${result.evidence.synced} sincronizada(s), ${result.evidence.pending} pendente(s), ${result.evidence.errors} com erro`;
        } else if (result?.error && audit?.auditId === scheduledAuditId) {
          saveState.textContent = `⚠ Salvo localmente · erro de sincronização: ${result.error.message || 'tente novamente'}`;
        }
      });
    }
  }

  async function completeAudit() {
    if (completionInFlight || !audit || localEditingBlockedId === audit.auditId ||
        audit.status === AUDIT_DATA.STATUS.COMPLETED) return;
    completionInFlight = true;
    const completeButton = content.querySelector('[data-complete]');
    if (completeButton) completeButton.disabled = true;
    const completingRecord = audit;
    const completingEnvironment = environment?.environmentId;
    const completingEditor = editorUserId;
    const isCurrentCompletion = () => audit?.auditId === completingRecord.auditId &&
      editorUserId === completingEditor && !modal.hidden &&
      environment?.environmentId === completingEnvironment;
    try {
    // Não permitir conclusão com seções sem revisão explícita.
    await evidenceSaveFinished;
    if (!isCurrentCompletion()) return;
    if (captureForm() === false) {
      window.alert('A auditoria não foi concluída: há um número inválido no formulário.');
      return;
    }
    const validation = AUDIT_VALIDATION.review(audit);
    if (!validation.valid) {
      saveState.textContent = '⚠ Auditoria ainda não concluída: ' + validation.errors.length + ' pendência(s) de validação.';
      const displayed = validation.errors.slice(0, 12);
      window.alert('A auditoria permanece como rascunho e nenhuma resposta foi descartada.\n\n' +
        displayed.map(item => '• ' + item.message).join('\n') +
        (validation.errors.length > displayed.length
          ? `\n... e mais ${validation.errors.length - displayed.length} pendência(s).\nRevise todas as etapas.` : ''));
      const missingIndex = AUDIT_DATA.stepsFor(audit).findIndex(step => step.id === validation.firstStep);
      if (missingIndex >= 0) {
        stepIndex = missingIndex;
        audit.currentStep = missingIndex;
      }
      scheduleSave(true);
      renderStep();
      return;
    }
    const previousStatus = audit.status;
    const previousCompletedAt = audit.completedAt;
    audit.status = AUDIT_DATA.STATUS.COMPLETED;
    audit.completedAt = now();
    audit.updatedAt = audit.completedAt;
    markDirty();
    try {
      await localSaveQueue.catch(() => {});
      if (!isCurrentCompletion()) return;
      await AUDIT_STORAGE.saveAudit(completingRecord, {
        expectedMutationId: persistedMutations.get(completingRecord.auditId) ?? null
      });
      persistedMutations.set(completingRecord.auditId, completingRecord.mutationId ?? null);
      if (!isCurrentCompletion()) return;
    } catch (error) {
      if (!isCurrentCompletion()) return;
      // Também proteger a tentativa de conclusão: não pode sobrescrever
      // uma edição salva na outra aba ou desaparecer sem cópia recuperável.
      const attemptedCompletion = structuredClone(audit);
      audit.status = previousStatus;
      audit.completedAt = previousCompletedAt;
      isDirty = true;
      if (error?.code === 'LOCAL_CONCURRENT_EDIT') {
        try {
          await protectConcurrentEditor(error, attemptedCompletion);
        } catch (preservationError) {
          error = Object.assign(new Error(
            'Não foi possível confirmar a cópia da conclusão em conflito. Não feche o navegador.'),
            { cause: preservationError });
        }
      }
      showLocalSaveError(error);
      window.alert('Não foi possível gravar a conclusão nesta versão da auditoria. A auditoria principal não será finalizada; confira a cópia em conflito antes de continuar.');
      return;
    }
    isDirty = false;
    window.dispatchEvent(new Event('audit:local-updated'));
    saveState.textContent = '✓ Auditoria concluída e salva localmente · aguardando sincronização';
    let remoteMessage = 'O registro permanece neste dispositivo até que a sincronização seja confirmada.';
    if (AUDIT_REMOTE.configured && navigator.onLine) {
      try {
        const result = await AUDIT_REMOTE.syncAudit(completingRecord);
        if (!isCurrentCompletion()) return;
        if (result.synced) {
          audit = result.audit;
          saveState.textContent = '✓ Auditoria concluída e sincronizada com o Supabase';
          remoteMessage = 'O Supabase confirmou o registro. A auditoria poderá ser recuperada em outro dispositivo autorizado.';
        } else if (result.evidence) {
          audit = result.audit;
          saveState.textContent = `⚠ Concluída e salva · ${result.evidence.pending} fotografia(s) pendente(s), ${result.evidence.errors} com erro`;
          remoteMessage = 'Os dados foram preservados, mas a auditoria não está completamente sincronizada enquanto houver evidências pendentes.';
        }
      } catch (error) {
        if (!isCurrentCompletion()) return;
        saveState.textContent = `⚠ Concluída e salva localmente · erro de sincronização: ${error.message || 'tente novamente'}`;
      }
    }
    if (!isCurrentCompletion()) return;
    content.innerHTML = `<div class="audit-empty"><h3>Auditoria concluída</h3><p>O registro não substitui auditorias anteriores. ${escapeHtml(remoteMessage)}</p><button class="audit-primary" type="button" data-done>Fechar</button></div>`;
    content.querySelector('[data-done]').addEventListener('click', closeModal);
    } finally {
      completionInFlight = false;
      if (completeButton?.isConnected) completeButton.disabled = false;
    }
  }
  const auditStatusLabels = Object.freeze({
    DRAFT: 'Rascunho',
    IN_PROGRESS: 'Em andamento',
    COMPLETED: 'Concluída'
  });
  const syncStateLabels = Object.freeze({
    SYNCED: '✓ Sincronizado',
    PENDING: 'Aguardando sincronização',
    ERROR: 'Erro de sincronização',
    CONFLICT: 'Conflito preservado',
    LOCAL_ONLY: 'Somente neste dispositivo'
  });

  function statusLabel(status) {
    return auditStatusLabels[status] || status;
  }

  function syncLabel(state) {
    return syncStateLabels[state] || 'Somente neste dispositivo';
  }

  function evidenceStatusMarkup(summary) {
    if (!summary?.total) return '<small>Sem fotografias</small>';
    if (summary.errors) return `<small class="sync-badge">${summary.errors} fotografia(s) com erro · ${summary.pending} pendente(s)</small>`;
    if (summary.pending) return `<small class="sync-badge">${summary.pending} fotografia(s) pendente(s)</small>`;
    return `<small class="sync-badge">✓ ${summary.synced} fotografia(s) confirmada(s)</small>`;
  }

  function markDirty() {
    isDirty = true;
    editGeneration += 1;
    audit.mutationId = uid('MUTATION');
    audit.syncState = AUDIT_REMOTE.configured ? 'PENDING' : 'LOCAL_ONLY';
    audit.syncError = null;
  }

  const authModal = document.getElementById('authModal');
  const authButton = document.getElementById('authBtn');
  const authForm = document.getElementById('authForm');
  const signupForm = document.getElementById('signupForm');
  const showSignupButton = document.getElementById('showSignupBtn');
  const backToLoginButton = document.getElementById('backToLoginBtn');
  const authStatus = document.getElementById('authStatus');
  const signOutButton = document.getElementById('signOutBtn');
  const syncNowButton = document.getElementById('syncNowBtn');
  const retryAccessButton = document.getElementById('retryAccessBtn');
  const exportBackupButton = document.getElementById('exportAuditBackupBtn');
  const restoreBackupButton = document.getElementById('restoreAuditBackupBtn');
  const adminPanel = document.getElementById('adminRequestsPanel');
  const adminList = document.getElementById('accountRequestsList');
  const adminStatus = document.getElementById('accountRequestsStatus');
  const refreshAccounts = document.getElementById('refreshAccountRequests');
  const participationList = document.getElementById('participationRequestsList');
  const participationStatus = document.getElementById('participationRequestsStatus');
  const refreshParticipation = document.getElementById('refreshParticipationRequests');
  let currentAccess = null;
  let authGeneration = 0;
  let accessRecoveryNeeded = false;
  let accessRecoveryInFlight = false;
  let lastAccessRecoveryAttempt = 0;
  let privateShutdownPromise = null;
  // Retém somente em memória a cópia de uma gravação que falhou ao trocar
  // de conta. Ela nunca deve ser exibida para uma identidade diferente.
  let quarantinedPrivateDraft = null;

  async function loadAccessRequests() {
    if (!currentAccess?.admin || currentAccess.offline) return;
    const generation = authGeneration;
    adminStatus.textContent = 'Consultando solicitações…';
    adminList.replaceChildren();
    try {
      const rows = await AUDIT_REMOTE.listAccessRequests();
      if (generation !== authGeneration || !currentAccess?.admin || adminPanel.hidden) return;
      adminStatus.textContent = rows.length ? `${rows.length} conta(s) encontrada(s)` : 'Nenhuma solicitação até agora.';
      for (const item of rows) {
        const card = document.createElement('article');
        card.className = 'admin-request-card';
        const heading = document.createElement('strong');
        heading.textContent = item.display_name || 'Sem nome informado';
        const info = document.createElement('p');
        info.textContent = `${item.email || 'Sem e-mail'} · ${item.confirmed ? 'E-mail confirmado' : 'Aguardando confirmação do e-mail'}`;
        const situation = document.createElement('small');
        situation.textContent = item.active ? 'Conta aprovada' : item.review_status === 'REJECTED' ? 'Acesso recusado' : 'Aguardando aprovação';
        card.append(heading, info, situation);
        const buttons = document.createElement('div');
        buttons.className = 'admin-request-actions';
        if (!item.active) {
          const approve = document.createElement('button');
          approve.type = 'button';
          approve.className = 'audit-primary';
          approve.textContent = 'Aprovar';
          approve.disabled = !item.confirmed;
          if (!item.confirmed) approve.title = 'A pessoa precisa confirmar seu e-mail.';
          approve.addEventListener('click', () => reviewRequest(item.user_id, true));
          buttons.append(approve);
        }
        if (item.review_status !== 'REJECTED' || item.active) {
          const reject = document.createElement('button');
          reject.type = 'button';
          reject.className = 'audit-secondary';
          reject.textContent = item.active ? 'Revogar acesso' : 'Recusar';
          reject.addEventListener('click', () => reviewRequest(item.user_id, false));
          buttons.append(reject);
        }
        card.append(buttons);
        adminList.append(card);
      }
    } catch (error) {
      if (generation !== authGeneration || !currentAccess?.admin) return;
      adminStatus.textContent = `Não foi possível carregar solicitações: ${error.message || error}`;
    }
  }

  async function reviewRequest(userId, approve) {
    if (!currentAccess?.admin || currentAccess.offline) return;
    const generation = authGeneration;
    const action = approve ? 'aprovar' : 'recusar/revogar';
    if (!window.confirm(`Deseja realmente ${action} o acesso desta conta?`)) return;
    if (generation !== authGeneration || !currentAccess?.admin) return;
    adminStatus.textContent = 'Salvando decisão…';
    try {
      await AUDIT_REMOTE.reviewAccessRequest(userId, approve);
      if (generation !== authGeneration || !currentAccess?.admin) return;
      await loadAccessRequests();
      if (generation !== authGeneration || !currentAccess?.admin) return;
      adminStatus.textContent = approve ? 'Conta aprovada. A pessoa já pode realizar auditorias.' : 'Acesso recusado ou revogado.';
    } catch (error) {
      if (generation !== authGeneration || !currentAccess?.admin) return;
      adminStatus.textContent = `Não foi possível salvar: ${error.message || error}`;
    }
  }

  async function loadAuditParticipationRequests() {
    if (!currentAccess?.admin || currentAccess.offline) return;
    const generation = authGeneration;
    participationStatus.textContent = 'Consultando solicitações de participação…';
    participationList.replaceChildren();
    try {
      const rows = await AUDIT_REMOTE.listAuditParticipationRequests();
      if (generation !== authGeneration || !currentAccess?.admin || adminPanel.hidden) return;
      participationStatus.textContent = rows.length
        ? `${rows.length} solicitação(ões) de participação.`
        : 'Nenhuma solicitação de participação.';
      for (const item of rows) {
        const env = AUDIT_DATA.getEnvironment(item.environment_id);
        const card = document.createElement('article');
        card.className = 'admin-request-card';
        const heading = document.createElement('strong');
        heading.textContent = env
          ? `${env.blockName} · ${env.roomNumber ? 'Sala ' + env.roomNumber : env.name}`
          : item.environment_id;
        const info = document.createElement('p');
        info.textContent = `${item.requester_name || 'Auditor'} (${item.requester_email || 'sem e-mail'}) · Responsável: ${item.responsible_name || 'Não informado'}`;
        const state = document.createElement('small');
        state.textContent = ({ PENDING: 'Aguardando aprovação', APPROVED: 'Participação autorizada',
          REJECTED: 'Solicitação recusada', REVOKED: 'Autorização revogada' })[item.status] || item.status;
        const actions = document.createElement('div');
        actions.className = 'admin-request-actions';
        if (item.status !== 'APPROVED') {
          const approve = document.createElement('button');
          approve.type = 'button';
          approve.className = 'audit-primary';
          approve.textContent = 'Autorizar participação';
          approve.addEventListener('click', () => reviewAuditParticipation(item.audit_id, item.requester_id, true));
          actions.append(approve);
        } else {
          const revoke = document.createElement('button');
          revoke.type = 'button';
          revoke.className = 'audit-secondary';
          revoke.textContent = 'Revogar participação';
          revoke.addEventListener('click', () => reviewAuditParticipation(item.audit_id, item.requester_id, false));
          actions.append(revoke);
        }
        card.append(heading, info, state, actions);
        participationList.append(card);
      }
    } catch (error) {
      if (generation !== authGeneration || !currentAccess?.admin) return;
      participationStatus.textContent = 'Falha ao consultar participações: ' + (error.message || error);
    }
  }

  async function reviewAuditParticipation(auditId, requesterId, approve) {
    if (!currentAccess?.admin || currentAccess.offline) return;
    const generation = authGeneration;
    if (!window.confirm(approve
      ? 'Autorizar este usuário a editar a auditoria indicada? O responsável original será mantido.'
      : 'Revogar a permissão de editar esta auditoria?')) return;
    if (generation !== authGeneration || !currentAccess?.admin) return;
    participationStatus.textContent = 'Registrando decisão…';
    try {
      await AUDIT_REMOTE.reviewAuditParticipation(auditId, requesterId, approve);
      if (generation !== authGeneration || !currentAccess?.admin) return;
      await loadAuditParticipationRequests();
      if (generation !== authGeneration || !currentAccess?.admin) return;
      participationStatus.textContent = approve
        ? 'Participação autorizada. A pessoa já pode continuar a auditoria existente.'
        : 'Permissão de participação revogada.';
    } catch (error) {
      if (generation !== authGeneration || !currentAccess?.admin) return;
      participationStatus.textContent = 'Falha ao registrar decisão: ' + (error.message || error);
    }
  }

  async function setAuthState(user, message = '', { forceRefresh = false } = {}) {
    const generation = ++authGeneration;
    const authenticated = Boolean(user);
    authButton.textContent = authenticated ? 'Minha conta' : 'Entrar';
    authForm.hidden = authenticated || !AUDIT_REMOTE.configured;
    signupForm.hidden = true;
    showSignupButton.hidden = authenticated || !AUDIT_REMOTE.configured;
    signOutButton.hidden = !authenticated;
    retryAccessButton.hidden = !authenticated;
    exportBackupButton.hidden = true;
    restoreBackupButton.hidden = true;
    syncNowButton.hidden = true;
    adminPanel.hidden = true;
    currentAccess = null;
    // Não manter nomes/e-mails de outras contas visíveis após sair ou trocar
    // de perfil, mesmo que uma consulta antiga termine mais tarde.
    adminList.replaceChildren();
    participationList.replaceChildren();
    adminStatus.textContent = '';
    participationStatus.textContent = '';
    if (!authenticated) {
      accessRecoveryNeeded = false;
      window.dispatchEvent(new CustomEvent('audit:access-updated', { detail: { authorized: false } }));
      authStatus.className = AUDIT_REMOTE.configured ? 'auth-status' : 'auth-status is-error';
      authStatus.textContent = message || (AUDIT_REMOTE.configured
        ? 'Consulte resultados publicados sem login ou entre com uma conta autorizada para auditar.'
        : 'Cadastro temporariamente indisponível. Supabase não configurado.');
      return;
    }
    authStatus.className = 'auth-status';
    authStatus.textContent = 'Verificando autorização da conta…';
    try {
      const access = await AUDIT_REMOTE.getAccess({ forceRefresh });
      if (generation !== authGeneration) return;
      currentAccess = access;
      // Se o banco estava pausado, revalidar quando a aba voltar a ficar ativa.
      // Não tentar novamente em loop para uma conta realmente não aprovada.
      accessRecoveryNeeded = !access || Boolean(access.offline);
      window.dispatchEvent(new CustomEvent('audit:access-updated', { detail: { authorized: Boolean(access?.canAudit) } }));
      if (!access?.canAudit) {
        // A conta segue autenticada, mas perdeu a permissão de auditar.
        // Retirar imediatamente formulários/históricos privados de exibição.
        await hidePrivateEditorBeforeAccountChange();
        if (generation !== authGeneration) return;
      }
      if (access?.canAudit) {
        exportBackupButton.hidden = false;
        restoreBackupButton.hidden = false;
        authStatus.className = message?.includes('gravação local falhou')
          ? 'auth-status is-error' : 'auth-status is-success';
        authStatus.textContent = message || `Conta autorizada (${access.admin ? 'Administrador' : 'Auditor'})${access.offline ? ' · autorização offline temporária' : ''}.`;
        syncNowButton.hidden = Boolean(access.offline);
        adminPanel.hidden = !access.admin || access.offline;
        if (access.admin && !access.offline) {
          loadAccessRequests();
          loadAuditParticipationRequests();
        }
        if (quarantinedPrivateDraft?.editorId === user.id) {
          try {
            const recovered = await retryQuarantinedDraft(user);
            if (generation !== authGeneration) return;
            if (recovered) authStatus.textContent +=
              ' A gravação que falhou antes da troca de conta foi recuperada neste dispositivo.';
          } catch (saveError) {
            if (generation !== authGeneration) return;
            authStatus.className = 'auth-status is-error';
            authStatus.textContent = 'Há alterações de uma troca de conta que ainda não puderam ser salvas neste dispositivo. ' +
              'Mantenha esta aba aberta e libere espaço; não limpe os dados do navegador.';
            console.warn('[AuditAuth] Gravação em quarentena não recuperada:', saveError);
          }
        }
      } else {
        authStatus.className = 'auth-status';
        authStatus.textContent = access?.reviewStatus === 'REJECTED'
          ? `Acesso revogado para ${user.email || 'esta conta'}.`
          : access?.reviewStatus === 'OFFLINE'
            ? 'O servidor não confirmou a autorização. Os dados locais permanecem no dispositivo; tente novamente com a conexão restabelecida.'
            : `A autorização não foi encontrada para ${user.email || 'esta conta'}. Verifique se o e-mail é o aprovado no sistema.`;
      }
    } catch (error) {
      if (generation !== authGeneration) return;
      accessRecoveryNeeded = true;
      window.dispatchEvent(new CustomEvent('audit:access-updated', { detail: { authorized: false } }));
      authStatus.className = 'auth-status is-error';
      authStatus.textContent = `Falha ao verificar autorização: ${error.message || error}`;
    }
  }

  // O navegador pode continuar online enquanto o projeto Supabase está pausado.
  // Quando o projeto reativa não há evento 'online': renovar autorização ao voltar
  // à aba, somente para falha temporária e sem repetir consultas constantemente.
  async function recoverTemporaryAccess() {
    // Revalidar tanto a conexão recuperada quanto permissões que podem
    // ter sido revogadas enquanto a aba estava oculta.
    const recheckNeeded = accessRecoveryNeeded || Boolean(currentAccess?.canAudit);
    const cooldown = accessRecoveryNeeded ? 15000 : 60000;
    if (!recheckNeeded || accessRecoveryInFlight || !navigator.onLine ||
        !currentSessionUserId || Date.now() - lastAccessRecoveryAttempt < cooldown) return;
    accessRecoveryInFlight = true;
    lastAccessRecoveryAttempt = Date.now();
    const expectedUserId = currentSessionUserId;
    try {
      const user = await AUDIT_REMOTE.sessionUser();
      if (user?.id !== expectedUserId || currentSessionUserId !== expectedUserId) return;
      await setAuthState(user, '', { forceRefresh: true });
      if (currentSessionUserId === expectedUserId && currentAccess?.canAudit && !currentAccess.offline) {
        // O evento 'online' não dispara quando um projeto Supabase pausado retorna.
        // Reenviar apenas após recuperar efetivamente a autorização no servidor.
        AUDIT_REMOTE.syncPending().catch(error =>
          console.warn('[AuditAuth] Retomada da sincronização pendente:', error));
      }
    } catch (error) {
      console.warn('[AuditAuth] Revalidação temporária indisponível:', error);
    } finally {
      accessRecoveryInFlight = false;
    }
  }
  window.addEventListener('focus', recoverTemporaryAccess);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') recoverTemporaryAccess();
  });

  function openAuthModal() {
    authModal.hidden = false;
    document.body.classList.add('audit-open');
    requestAnimationFrame(() => authModal.querySelector('input:not([hidden]), button')?.focus());
  }
  function closeAuthModal() {
    authModal.hidden = true;
    if (modal.hidden && centerModal.hidden) document.body.classList.remove('audit-open');
    authButton.focus();
  }
  authButton.addEventListener('click', openAuthModal);
  retryAccessButton.addEventListener('click', async () => {
    retryAccessButton.disabled = true;
    authStatus.textContent = 'Revalidando conta e permissões no servidor…';
    try {
      const user = await AUDIT_REMOTE.sessionUser();
      if (!user) {
        await setAuthState(null, 'Sessão não encontrada. Entre novamente.');
      } else {
        await setAuthState(user, '', { forceRefresh: true });
      }
    } catch (error) {
      authStatus.className = 'auth-status is-error';
      authStatus.textContent = 'Não foi possível revalidar a conta: ' + (error.message || error);
    } finally { retryAccessButton.disabled = false; }
  });
  authModal.querySelectorAll('[data-auth-close]').forEach(element => element.addEventListener('click', closeAuthModal));
  showSignupButton.addEventListener('click', () => {
    authForm.hidden = true;
    signupForm.hidden = false;
    showSignupButton.hidden = true;
    authStatus.className = 'auth-status';
    authStatus.textContent = 'Solicite sua conta. O administrador precisará aprovar o acesso.';
    signupForm.querySelector('input')?.focus();
  });
  backToLoginButton.addEventListener('click', () => {
    signupForm.hidden = true;
    authForm.hidden = false;
    showSignupButton.hidden = false;
  });
  signupForm.addEventListener('submit', async event => {
    event.preventDefault();
    const values = new FormData(signupForm);
    const button = signupForm.querySelector('button[type="submit"]');
    button.disabled = true;
    authStatus.textContent = 'Enviando solicitação…';
    try {
      const result = await AUDIT_REMOTE.requestAccount(values.get('displayName'), values.get('email'), values.get('password'));
      signupForm.reset();
      signupForm.hidden = true;
      if (result?.session?.user) {
        await setAuthState(result.session.user);
      } else {
        authForm.hidden = false;
        showSignupButton.hidden = false;
      }
      authStatus.className = 'auth-status is-success';
      authStatus.textContent = 'Solicitação registrada. Se receber um e-mail de confirmação, confirme o endereço. A autorização para auditar depende de aprovação do administrador.';
    } catch (error) {
      authStatus.className = 'auth-status is-error';
      authStatus.textContent = `Não foi possível solicitar a conta: ${error.message || error}`;
    } finally { button.disabled = false; }
  });
  authForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = authForm.querySelector('[type="submit"]');
    if (button.disabled) return;
    button.disabled = true;
    const values = new FormData(authForm);
    authStatus.className = 'auth-status';
    authStatus.textContent = 'Autenticando…';
    try {
      const user = await AUDIT_REMOTE.signIn(values.get('email'), values.get('password'));
      authForm.reset();
      await setAuthState(user);
    } catch (error) {
      authStatus.className = 'auth-status is-error';
      authStatus.textContent = `Não foi possível entrar: ${error.message || error}`;
    } finally {
      button.disabled = false;
    }
  });
  // Primeiro ocultar TODAS as superfícies privadas, inclusive histórico,
  // Central de Auditorias e listas administrativas. Isso é síncrono:
  // não depender da rede nem de confirmação de gravação para esconder dados.
  function maskPrivateSurfaces() {
    ++historyRequestId;
    clearTimeout(saveTimer);
    modal.hidden = true;
    content.replaceChildren();
    title.textContent = 'Auditoria ambiental';
    environmentLabel.textContent = '';
    saveState.textContent = 'Sessão alterada. Dados privados ocultados.';
    ++centerRequestId;
    clearTimeout(centerSearchTimer);
    centerRecords = [];
    centerResults.replaceChildren();
    centerModal.hidden = true;
    centerIsAdmin = false;
    centerCanAudit = false;
    centerLoadNote = '';
    // Os cartões do bloco também podem exibir ocupação e nome do
    // responsável. Removê-los ao trocar a conta; o mapa público permanece.
    document.querySelectorAll?.('.block-environment-list')?.forEach(section => section.remove());
    adminPanel.hidden = true;
    adminList.replaceChildren();
    participationList.replaceChildren();
    adminStatus.textContent = '';
    participationStatus.textContent = '';
    authStatus.className = 'auth-status';
    authStatus.textContent = 'Sessão alterada · dados privados ocultados.';
    if (authModal.hidden) document.body.classList.remove('audit-open');
  }

  // A cópia pendente é regravada APENAS se o mesmo usuário autenticado e
  // aprovado voltar. Uma outra conta não pode consultar ou recuperá-la.
  async function retryQuarantinedDraft(user) {
    const pending = quarantinedPrivateDraft;
    if (!pending || !user || pending.editorId !== user.id) return false;
    const saved = await AUDIT_STORAGE.saveAudit(pending.record, {
      expectedMutationId: pending.expectedMutationId,
      enforceActiveUniqueness: true
    });
    if (quarantinedPrivateDraft === pending) quarantinedPrivateDraft = null;
    persistedMutations.set(saved.auditId, saved.mutationId ?? null);
    window.dispatchEvent(new Event('audit:local-updated'));
    return true;
  }

  function hidePrivateEditorBeforeAccountChange() {
    // Eventos SIGNED_OUT e SIGNED_IN podem chegar durante a mesma gravação.
    // Reutilizar a tentativa original, sem reabrir o formulário.
    if (privateShutdownPromise) {
      maskPrivateSurfaces();
      return privateShutdownPromise;
    }
    const previous = audit && editorUserId ? {
      auditId: audit.auditId, editorId: editorUserId,
      expectedMutationId: persistedMutations.get(audit.auditId) ?? null
    } : null;
    let captureFailure = null;
    if (previous && !modal.hidden && content.querySelector('#auditForm') &&
        audit.status !== AUDIT_DATA.STATUS.COMPLETED) {
      try {
        if (captureForm() === false)
          throw new Error('O formulário possui um número inválido que não pôde ser capturado.');
      } catch (error) { captureFailure = error; }
    }
    // O campo HTML é ocultado ANTES da primeira espera por IndexedDB/foto.
    maskPrivateSurfaces();
    if (!previous) return Promise.resolve();
    const task = (async () => {
      try {
        if (captureFailure) throw captureFailure;
        await evidenceSaveFinished;
        const result = await saveNow({ scheduleRemote: false });
        if (result?.error || isDirty)
          throw result?.error || Error('Alterações locais ainda não confirmadas.');
      } catch (error) {
        // Se o IndexedDB falhar, preservar o último snapshot possível em
        // memória, sem voltar a exibir a tela privada após o logout.
        if (audit?.auditId === previous.auditId) {
          quarantinedPrivateDraft = {
            ...previous,
            record: structuredClone(audit)
          };
        }
        throw error;
      } finally {
        if (audit?.auditId === previous.auditId &&
            editorUserId === previous.editorId) {
          audit = null;
          environment = null;
          editorUserId = null;
          editGeneration += 1;
          isDirty = false;
        }
      }
    })();
    privateShutdownPromise = task;
    return task.finally(() => {
      if (privateShutdownPromise === task) privateShutdownPromise = null;
    });
  }

  signOutButton.addEventListener('click', async () => {
    if (signOutButton.disabled) return;
    signOutButton.disabled = true;
    try {
      await hidePrivateEditorBeforeAccountChange();
      await AUDIT_REMOTE.signOut();
      await setAuthState(null, 'Sessão encerrada. Nenhuma auditoria local foi apagada.');
    } catch (error) {
      authStatus.className = 'auth-status is-error';
      authStatus.textContent = 'Não foi possível confirmar a gravação ou encerrar a sessão. ' +
        'Se a gravação falhou, os dados privados permanecem ocultos. ' +
        'Não limpe o navegador; tente novamente na conta original. ' +
        String(error?.message || error);
    } finally {
      signOutButton.disabled = false;
    }
  });
  syncNowButton.addEventListener('click', async () => {
    if (syncNowButton.disabled) return;
    syncNowButton.disabled = true;
    authStatus.className = 'auth-status';
    authStatus.textContent = 'Sincronizando registros pendentes…';
    try {
      const result = await AUDIT_REMOTE.syncPending();
      authStatus.className = result.failed || result.recoveryError ? 'auth-status is-error' : 'auth-status is-success';
      authStatus.textContent = result.skipped
        ? result.reason === 'ALREADY_SYNCING'
          ? 'Já existe uma sincronização em andamento. Aguarde sua conclusão e consulte o histórico.'
          : 'Nada foi enviado. Verifique a conexão e a autorização.'
        : `${result.synced} registro(s) sincronizado(s); ${result.failed} falha(s); ${result.pendingEvidence || 0} evidência(s) pendente(s).` +
          (result.recoveryError
            ? ' O envio foi processado, mas não foi possível atualizar as cópias remotas: ' + result.recoveryError
            : '');
    } catch (error) {
      authStatus.className = 'auth-status is-error';
      authStatus.textContent = `Falha na sincronização: ${error.message || error}`;
    } finally {
      syncNowButton.disabled = false;
    }
  });
  refreshAccounts.addEventListener('click', loadAccessRequests);
  refreshParticipation.addEventListener('click', loadAuditParticipationRequests);
  // v16: central de consulta, sem regravar auditorias nem iniciar sincronizacao automatica.
  const centerModal = document.getElementById('auditCenterModal');
  const centerButton = document.getElementById('auditCenterBtn');
  const centerSearch = document.getElementById('auditCenterSearch');
  const centerFilter = document.getElementById('auditCenterFilter');
  const centerResults = document.getElementById('auditCenterResults');
  const centerSummary = document.getElementById('auditCenterSummary');
  let centerRecords = [];
  let centerRequestId = 0;
  let centerLoadNote = '';
  let centerIsAdmin = false;
  let centerCanAudit = false;
  let centerFocus = null;
  let centerSearchTimer = null;

  function centerStatus(item) {
    if (item.status === 'COMPLETED') return 'Concluída';
    // O Supabase pode confirmar um rascunho com apenas a data automática.
    // Não confundir sincronização com coleta efetivamente preenchida.
    if (!item.remoteOnly && !item.occupancyOnly && !item.publicOnly &&
        !AUDIT_SYNC_CORE.hasCollectedAnswers(item))
      return 'Sem respostas de coleta';
    return item.status === 'IN_PROGRESS' ? 'Em andamento' : 'Rascunho';
  }

  function renderCenter() {
    const query = centerSearch.value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const filter = centerFilter.value;
    const rows = centerRecords.filter(item => {
      const env = AUDIT_DATA.getEnvironment(item.environmentId);
      const searchable = [env?.name, env?.blockName, env?.roomNumber, item.environmentId, item.auditId].join(' ')
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (query && !searchable.includes(query)) return false;
      if (filter === 'COMPLETED' && item.status !== 'COMPLETED') return false;
      if (filter === 'ACTIVE' && item.status === 'COMPLETED') return false;
      if (filter === 'PENDING' && !['LOCAL_ONLY', 'PENDING', 'ERROR', 'CONFLICT'].includes(item.syncState)) return false;
      return true;
    });
    centerSummary.textContent = `${rows.length} de ${centerRecords.length} auditoria(s) acessível(is). ${centerLoadNote}`;
    centerResults.replaceChildren();
    if (!rows.length) {
      const empty = document.createElement('p');
      empty.className = 'audit-center-empty';
      empty.textContent = !centerCanAudit && !query && filter === 'ALL'
        ? 'Ainda não há resultados publicados. As auditorias em andamento permanecem privadas até serem concluídas, sincronizadas e autorizadas para publicação.'
        : 'Nenhuma auditoria encontrada para estes filtros.';
      centerResults.append(empty);
      return;
    }
    for (const item of rows) {
      const env = AUDIT_DATA.getEnvironment(item.environmentId);
      const card = document.createElement('article');
      card.className = 'audit-center-card';
      const heading = document.createElement('strong');
      heading.textContent = env ? `${env.blockName} · ${env.roomNumber ? 'Sala ' + env.roomNumber + ' — ' : ''}${env.name}` : item.environmentId;
      const info = document.createElement('p');
      info.textContent = item.occupancyOnly
        ? `${centerStatus(item)} · Ambiente ocupado por outro auditor · ${item.updatedAt ? new Date(item.updatedAt).toLocaleString('pt-BR') : 'Sem data'}`
        : `${centerStatus(item)} · ${item.syncState === 'SYNCED' ? 'Sincronizada' : item.syncState === 'CONFLICT' ? 'Conflito preservado' : item.remoteOnly ? 'No Supabase' : 'Local / pendente'} · ${item.updatedAt ? new Date(item.updatedAt).toLocaleString('pt-BR') : 'Sem data'}`;
      if (item.responsibleName) info.textContent += ` · Responsável: ${item.responsibleName}`;
      if (item.correctionOfAuditId)
        info.textContent += ` · Retificação vinculada: ${item.correctionOfAuditId}`;
      const action = document.createElement('button');
      action.type = 'button';
      const published = Boolean(item.publicOnly || item.isPublic);
      action.textContent = published ? 'Ver resultados públicos'
        : item.remoteOnly ? 'Ver dados no Supabase' : 'Ver histórico';
      action.disabled = !published && !env?.mapId;
      if (!item.occupancyOnly) action.addEventListener('click', async () => {
        centerModal.hidden = true;
        try {
          if (published) await showPublicAudit(item.auditId);
          else if (item.remoteOnly) {
            // Abrir a auditoria selecionada, não apenas o histórico da sala.
            const record = await AUDIT_REMOTE.getPrivateHistoryRecord(item.auditId);
            environment = AUDIT_DATA.getEnvironmentByMapId(env.mapId);
            audit = null;
            editorUserId = null;
            openModal();
            environmentLabel.textContent = env
              ? `${env.blockName} · ${env.roomNumber ? 'Sala ' + env.roomNumber : env.name}`
              : item.environmentId;
            renderLocalAuditDetails(record, env.mapId, 'remote');
          } else await openHistory(env.mapId);
        } catch (error) {
          console.error('[AuditCenter]', error);
          centerModal.hidden = false;
          window.alert('Falha ao consultar a auditoria: ' + (error.message || error));
        }
      });
      if (item.occupancyOnly) {
        action.textContent = item.participationStatus === 'APPROVED'
          ? 'Continuar auditoria compartilhada'
          : item.participationStatus === 'PENDING'
            ? 'Aguardando aprovação'
            : 'Solicitar participação';
        action.disabled = item.participationStatus === 'PENDING';
        action.addEventListener('click', async () => {
          action.disabled = true;
          try {
            if (item.participationStatus === 'APPROVED') {
              await openSharedAudit(item.auditId);
            } else if (window.confirm('Solicitar participação na auditoria de ' +
              (item.responsibleName || 'outro auditor') + '? O administrador precisará aprovar.')) {
              await AUDIT_REMOTE.requestAuditParticipation(item.auditId);
              await openCenter();
            }
          } catch (error) {
            window.alert('Não foi possível processar a participação: ' + (error.message || error));
          } finally { action.disabled = false; }
        });
        card.append(heading, info, action);
        centerResults.append(card);
        continue;
      }
      if (item.publicOnly) {
        const note = document.createElement('small');
        note.textContent = 'Registro público concluído';
        card.append(note);
      }
      card.append(heading, info, action);
      if (centerIsAdmin && item.status === 'COMPLETED' &&
          item.syncState === 'SYNCED' && (item.remoteOnly || item.hasRemote) &&
          item.remoteConfirmed !== false && !item.publicOnly) {
        const publication = document.createElement('button');
        publication.type = 'button';
        publication.className = 'audit-secondary';
        publication.textContent = item.isPublic ? 'Retirar publicação' : 'Publicar resultado';
        publication.addEventListener('click', async () => {
          const willPublish = !item.isPublic;
          if (!window.confirm(willPublish
            ? 'Publicar o resultado sanitizado desta auditoria para todos os visitantes?'
            : 'Retirar este resultado da consulta pública?')) return;
          publication.disabled = true;
          try {
            await AUDIT_REMOTE.setPublication(item.auditId, willPublish);
            await openCenter();
          } catch (error) {
            publication.disabled = false;
            window.alert('Falha ao alterar publicação: ' + (error.message || error));
          }
        });
        card.append(publication);
      }
      centerResults.append(card);
    }
  }

  async function openCenter() {
    const requestId = ++centerRequestId;
    centerFocus = document.activeElement;
    centerModal.hidden = false;
    document.body.classList.add('audit-open');
    centerSummary.textContent = 'Carregando registros locais…';
    centerResults.replaceChildren();
    const isCurrent = () => requestId === centerRequestId && !centerModal.hidden;
    try {
      let access = currentAccess?.canAudit ? currentAccess : null;
      if (!access) {
        try { access = await AUDIT_REMOTE.getAccess(); }
        catch (error) { console.warn('[AuditCenter] Autorização indisponível:', error); }
      }
      if (!isCurrent()) return;
      centerIsAdmin = Boolean(access?.admin);
      centerCanAudit = Boolean(access?.canAudit);
      const owner = access?.canAudit ? await AUDIT_REMOTE.ownerKey() : null;
      const deviceKey = access?.canAudit ? `LOCAL:${await AUDIT_STORAGE.getDeviceId()}` : null;
      const all = access?.canAudit ? await AUDIT_STORAGE.listAudits() : [];
      if (!isCurrent()) return;
      const localRecords = all.filter(item => {
        if (AUDIT_SYNC_CORE.isRecoveryAudit(item)) return false;
        if (access.admin) return true;
        const recordOwner = AUDIT_SYNC_CORE.ownerKey(item);
        return recordOwner === owner || (recordOwner === deviceKey && item.ownerId == null);
      });
      const merged = new Map(localRecords.map(item => [item.auditId, item]));
      const refresh = () => {
        if (!isCurrent()) return;
        centerRecords = [...merged.values()].sort((a, b) =>
          String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
        renderCenter();
      };
      centerLoadNote = navigator.onLine
        ? 'Registros locais carregados; consultando o Supabase em segundo plano…'
        : 'Somente registros locais (sem conexão).';
      refresh(); // Não esperar o servidor para mostrar os registros do navegador.
      centerSearch.focus();
      if (AUDIT_REMOTE.configured && navigator.onLine) {
        AUDIT_REMOTE.listAccessibleAudits().then(remote => {
          if (!isCurrent()) return;
          for (const item of remote.items) {
            const existing = merged.get(item.auditId);
            // A central exibe metadados remotos; nunca regrava o IndexedDB.
            // Dados locais pendentes continuam sendo a versão visível.
            if (!existing) merged.set(item.auditId, item);
            else merged.set(item.auditId, { ...existing,
              isPublic: Boolean(item.isPublic),
              remoteConfirmed: Boolean(item.syncComplete), hasRemote: true });
          }
          centerLoadNote = access?.canAudit
            ? 'Inclui registros autorizados do Supabase e resultados públicos.'
            : 'Consulta livre: somente auditorias publicadas.';
          if (remote.limited) centerLoadNote += ' Consulta limitada aos 1.000 registros mais recentes por origem.';
          if (remote.partialFailures?.length) centerLoadNote +=
            ' Atenção: consulta parcial — ' + remote.partialFailures.join(', ') + '. Tente atualizar.';
          refresh();
        }).catch(error => {
          if (!isCurrent()) return;
          centerLoadNote = 'Consulta ao servidor indisponível; registros locais preservados.';
          console.warn('[AuditCenter] Falha ao consultar Supabase:', error);
          refresh();
        });
      }
    } catch (error) {
      if (!isCurrent()) return;
      centerSummary.textContent = 'Não foi possível carregar as auditorias locais. Seus registros permanecem no navegador.';
      console.error('[AuditCenter]', error);
    }
  }

  function closeCenter() {
    ++centerRequestId;
    clearTimeout(centerSearchTimer);
    centerModal.hidden = true;
    if (modal.hidden && authModal.hidden) document.body.classList.remove('audit-open');
    centerFocus?.focus();
  }

  centerButton.addEventListener('click', openCenter);
  centerModal.querySelectorAll('[data-center-close]').forEach(button => button.addEventListener('click', closeCenter));
  // Evita reconstruir centenas de cards a cada tecla em celulares modestos.
  centerSearch.addEventListener('input', () => {
    clearTimeout(centerSearchTimer);
    centerSearchTimer = setTimeout(renderCenter, 130);
  });
  centerFilter.addEventListener('change', () => {
    clearTimeout(centerSearchTimer);
    renderCenter();
  });
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !centerModal.hidden) {
      event.preventDefault();
      closeCenter();
    }
  });

  // No celular, abas podem ser suspensas sem um evento de saída completo.
  // Persistência antecipada quando a página perde visibilidade.
  function persistOnBackground() {
    if (!audit || modal.hidden || audit.status === AUDIT_DATA.STATUS.COMPLETED) return;
    if (content.querySelector('#auditForm') && captureForm() === false) {
      // O navegador pode ser suspenso antes de uma correção. Não substituir
      // o último snapshot válido por uma cadeia numérica vazia.
      console.warn('[AuditLocalSave] Número inválido ainda exibido; última medição válida mantida.');
      return;
    }
    clearTimeout(saveTimer);
    saveNow({ scheduleRemote: false }).catch(showLocalSaveError);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistOnBackground();
  });
  window.addEventListener('pagehide', persistOnBackground);
  window.addEventListener('beforeunload', event => {
    if (!audit || modal.hidden || (!isDirty && !savingWrites && !evidenceWriteActive)) return;
    event.preventDefault();
    event.returnValue = '';
  });

  window.addEventListener('audit:start', event => openAudit(event.detail.mapId));
  window.addEventListener('audit:history', event => openHistory(event.detail.mapId));
  window.addEventListener('campus:location-selected', event => showBlockEnvironments(event.detail.item));
  modal.querySelectorAll('[data-audit-close]').forEach(element => element.addEventListener('click', closeModal));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modal.hidden) {
      event.preventDefault();
      closeModal();
    }
  });
  window.addEventListener('online', () => { if (!modal.hidden) saveState.textContent = 'Conexão restabelecida · sincronização será tentada'; });
  window.addEventListener('offline', () => { if (!modal.hidden) saveState.textContent = 'Modo offline · dados permanecem salvos neste dispositivo'; });
  // Login, logout, renovação de token e revogação não podem manter
  // dados privados de um usuário anterior expostos no navegador.
  let currentSessionUserId = null;
  let authEventSerial = 0;
  AUDIT_REMOTE.onAuthStateChange(async (event, user) => {
    const nextUserId = user?.id || null;
    const identityChanged = currentSessionUserId !== nextUserId ||
      event === 'SIGNED_OUT';
    const serial = ++authEventSerial;
    currentSessionUserId = nextUserId;
    if (event === 'TOKEN_REFRESHED' && !identityChanged &&
        currentAccess?.canAudit) {
      // Um token renovado não comprova que a autorização no perfil continua
      // válida. Revalidar ao voltar à aba (limitado para não gerar excesso).
      recoverTemporaryAccess().catch(error =>
        console.warn('[AuditAuth] Revalidação após renovar token:', error));
      return;
    }
    let saveError = null;
    if (identityChanged) {
      ++authGeneration; // Descarta respostas antigas de ADMIN/AUDITOR.
      currentAccess = null;
      authStatus.textContent = 'Sessão alterada · protegendo informações privadas…';
      try {
        // O formulário e os dados privados são ocultados SINCRONAMENTE antes
        // de qualquer espera por IndexedDB ou pelo Supabase.
        await hidePrivateEditorBeforeAccountChange();
      } catch (error) {
        saveError = error;
        console.warn('[AuditAuth] Ocultei a interface, mas o salvamento não foi confirmado:', error);
      }
    }
    if (serial !== authEventSerial || currentSessionUserId !== nextUserId) return;
    const warning = saveError
      ? 'A sessão mudou e a tela privada foi ocultada, mas a última gravação local falhou. Não feche nem limpe o navegador; retorne à conta original para tentar recuperar.'
      : '';
    setAuthState(user, warning, { forceRefresh: identityChanged })
      .catch(error => console.error('[Auth]', error));
  });

  AUDIT_STORAGE.openDatabase().catch(error => console.error('[AuditStorage]', error));

  return Object.freeze({ openAudit, openHistory });
})();

globalThis.AUDIT_APP = AUDIT_APP;
