'use strict';
// Dados e IDs estritamente fictícios: nenhuma conexão com produção ou GitHub Actions.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

function fixture(initial = null) {
  const tables = {
    audits: new Map(initial ? [[initial.auditId, structuredClone(initial)]] : []),
    conflicts: new Map(),
    evidence: new Map(),
    meta: new Map()
  };
  let serial = 0;
  let failConflicts = false;
  const keyFor = { audits:'auditId', conflicts:'conflictId', evidence:'evidenceId', meta:'key' };
  const db = {
    transaction(names, mode) {
      const stores = Array.isArray(names) ? names : [names];
      const staged = Object.fromEntries(stores.map(name => [
        name, new Map([...tables[name]].map(([id, value]) => [id, structuredClone(value)]))
      ]));
      let pending = 0, stopped = false, committed = false;
      let tx;
      function finish() {
        queueMicrotask(() => {
          if (stopped || committed || pending) return;
          committed = true;
          if (mode !== 'readonly') for (const name of stores) tables[name] = staged[name];
          tx.oncomplete?.();
        });
      }
      function request(action) {
        pending += 1;
        const req = {};
        queueMicrotask(() => {
          if (stopped) return;
          try {
            req.result = action();
            req.onsuccess?.();
          } catch (error) {
            req.error = error;
            req.onerror?.();
            if (!stopped) tx.abort(error);
          }
          pending -= 1;
          finish();
        });
        return req;
      }
      tx = {
        error:null, oncomplete:null, onabort:null,
        abort(reason) {
          if (stopped) return;
          stopped = true;
          tx.error = reason || Error('Transação abortada para teste.');
          tx.onabort?.();
        },
        objectStore(name) {
          assert.ok(stores.includes(name), 'Store fora da transação: ' + name);
          const map = staged[name];
          const key = keyFor[name];
          return {
            get(id) { return request(() => structuredClone(map.get(id))); },
            getAll() { return request(() => [...map.values()].map(x => structuredClone(x))); },
            index(indexName) {
              assert.equal(name,'conflicts');
              assert.equal(indexName,'sourceAuditId');
              return {
                getAll(auditId) {
                  return request(() => [...map.values()].filter(item =>
                    item.sourceAuditId === auditId).map(item => structuredClone(item)));
                }
              };
            },
            put(value) {
              return request(() => {
                map.set(value[key],structuredClone(value));
                return value[key];
              });
            },
            add(value) {
              return request(() => {
                if (name === 'conflicts' && failConflicts)
                  throw Object.assign(Error('Espaço de armazenamento insuficiente.'), {name:'QuotaExceededError'});
                if (map.has(value[key])) throw Error('ID duplicado');
                map.set(value[key],structuredClone(value));
                return value[key];
              });
            }
          };
        }
      };
      finish();
      return tx;
    },
    close() {}
  };
  const indexedDB = {open() {
    const request = {result:db};
    queueMicrotask(() => request.onsuccess?.());
    return request;
  }};
  const coreContext = {structuredClone,console};
  vm.runInNewContext(read('audit-sync-core.js'),coreContext);
  function tab() {
    const context = {
      indexedDB,structuredClone,console,
      crypto:{randomUUID:()=>String(++serial)},
      AUDIT_SYNC_CORE:coreContext.AUDIT_SYNC_CORE,
      AUDIT_DATA:{STATUS:{COMPLETED:'COMPLETED'}},
      Date,Math,Promise,queueMicrotask
    };
    vm.runInNewContext(read('audit-storage.js'),context);
    return context.AUDIT_STORAGE;
  }
  return {
    tab, tables,
    setConflictWriteFailure(value) { failConflicts = value; },
    stored() { return structuredClone(tables.audits.get('AUDIT-FICTICIA')); },
    conflicts() { return [...tables.conflicts.values()].map(x => structuredClone(x)); }
  };
}

function record(mutationId = 'M0') {
  return {
    auditId:'AUDIT-FICTICIA', environmentId:'BLOCO-FICTICIO-SALA-1',
    status:'IN_PROGRESS', ownerId:'USUARIO-FICTICIO', mutationId,
    updatedAt:'2026-12-01T15:00:00.000Z', serverRevision:1, syncState:'PENDING',
    data:{lighting:{led:'2'},waterWaste:{hasHydraulics:'Não'}}, evidenceIds:[]
  };
}

test('duas abas não podem sobrescrever as respostas uma da outra', async () => {
  const f = fixture(record()), a=f.tab(), b=f.tab();
  const originalA=await a.getAudit('AUDIT-FICTICIA');
  const originalB=await b.getAudit('AUDIT-FICTICIA');
  originalA.mutationId='M-A';
  originalA.data.lighting.led='8';
  await a.saveAudit(originalA,{expectedMutationId:'M0'});
  originalB.mutationId='M-B';
  originalB.data.waterWaste.hasHydraulics='Sim';
  await assert.rejects(b.saveAudit(originalB,{expectedMutationId:'M0'}),
    error=>error.code==='LOCAL_CONCURRENT_EDIT' && Boolean(error.conflictId));
  assert.equal(f.stored().data.lighting.led,'8');
  assert.equal(f.stored().data.waterWaste.hasHydraulics,'Não');
  assert.equal(f.stored().syncState,'CONFLICT');
  assert.equal(f.stored().localConcurrentConflict,true);
  assert.equal(f.conflicts().length,1);
  assert.equal(f.conflicts()[0].localSnapshot.data.lighting.led,'8');
  assert.equal(f.conflicts()[0].remoteSnapshot.data.waterWaste.hasHydraulics,'Sim');
});

test('edicoes sequenciais da mesma aba continuam sendo aceitas', async () => {
  const f=fixture(record()),a=f.tab();
  const first=await a.getAudit('AUDIT-FICTICIA');
  first.mutationId='M1'; first.data.lighting.led='3';
  await a.saveAudit(first,{expectedMutationId:'M0'});
  const second=structuredClone(first);
  second.mutationId='M2'; second.data.waterWaste.hasHydraulics='Sim';
  await a.saveAudit(second,{expectedMutationId:'M1'});
  assert.equal(f.stored().mutationId,'M2');
  assert.equal(f.stored().data.lighting.led,'3');
  assert.equal(f.stored().data.waterWaste.hasHydraulics,'Sim');
  assert.equal(f.conflicts().length,0);
});

test('confirmacao remota tardia nao libera auditoria com conflito local', async () => {
  const f=fixture(record()),a=f.tab(),b=f.tab();
  const first=await a.getAudit('AUDIT-FICTICIA');
  first.mutationId='M1'; first.data.lighting.led='10';
  await a.saveAudit(first,{expectedMutationId:'M0'});
  const stale=record('M2'); stale.data.waterWaste.hasHydraulics='Sim';
  await assert.rejects(b.saveAudit(stale,{expectedMutationId:'M0'}));
  const ack={...first,syncState:'SYNCED',serverRevision:2};
  const result=await a.saveRemoteAcknowledgment(ack,'M1');
  assert.equal(result.superseded,true);
  assert.equal(f.stored().syncState,'CONFLICT');
  assert.equal(f.stored().data.lighting.led,'10');
  assert.equal(f.conflicts().length,1);
});

test('uma tentativa posterior a conflito tambem fica preservada, sem alterar a principal', async () => {
  const f=fixture(record()),a=f.tab(),b=f.tab();
  const first=record('M1'); first.data.lighting.led='9';
  await a.saveAudit(first,{expectedMutationId:'M0'});
  await assert.rejects(b.saveAudit(record('M2'),{expectedMutationId:'M0'}));
  const newer=record('M3'); newer.data.lighting.led='12';
  await assert.rejects(a.saveAudit(newer,{expectedMutationId:'M1'}),
    e=>e.code==='LOCAL_CONCURRENT_EDIT');
  assert.equal(f.stored().data.lighting.led,'9');
  assert.equal(f.conflicts().length,2);
  assert.equal(f.conflicts()[1].remoteSnapshot.data.lighting.led,'12');
});

test('falha de cota ao gravar conflito cancela toda a transacao', async () => {
  const f=fixture(record()),a=f.tab(),b=f.tab();
  const first=record('M1');first.data.lighting.led='4';
  await a.saveAudit(first,{expectedMutationId:'M0'});
  f.setConflictWriteFailure(true);
  await assert.rejects(b.saveAudit(record('M2'),{expectedMutationId:'M0'}));
  assert.equal(f.stored().mutationId,'M1');
  assert.equal(f.stored().data.lighting.led,'4');
  assert.equal(f.stored().localConcurrentConflict,undefined);
  assert.equal(f.conflicts().length,0);
});

test('rascunho legado sem mutationId impede segunda aba apos primeiro salvamento', async () => {
  const original=record(null);
  const f=fixture(original),a=f.tab(),b=f.tab();
  const newer=record('M1');
  await a.saveAudit(newer,{expectedMutationId:null});
  await assert.rejects(b.saveAudit(record('M2'),{expectedMutationId:null}),
    e=>e.code==='LOCAL_CONCURRENT_EDIT');
  assert.equal(f.stored().mutationId,'M1');
});

test('registro ausente nao pode ser recriado silenciosamente pela aba antiga', async () => {
  const f=fixture(),a=f.tab();
  await assert.rejects(a.saveAudit(record('M1'),{expectedMutationId:'M0'}),
    e=>e.code==='LOCAL_CONCURRENT_EDIT');
  assert.equal(f.stored(),undefined);
  assert.equal(f.conflicts().length,1);
});

test('caminhos de entrada do editor usam a revisao persistida', () => {
  const source=read('audit-app.js');
  assert.match(source,/expectedMutationId:\s*persistedMutations\.get\(snapshot\.auditId\)/);
  assert.match(source,/expectedMutationId:\s*persistedMutations\.get\(completingRecord\.auditId\)/);
  assert.match(source,/localEditingBlockedId = audit\.auditId/);
  assert.match(source,/content\.innerHTML = '<div class="audit-empty"><h3>Edição simultânea/);
  assert.match(source,/persistedMutations\.set\(record\.auditId/);
});

test('modulo de armazenamento continua com sintaxe valida', () => {
  assert.doesNotThrow(()=>new vm.Script(read('audit-storage.js')));
  assert.doesNotThrow(()=>new vm.Script(read('audit-app.js')));
});

test('reconhecimento manual mantém auditoria principal e todas as cópias', async () => {
  const f=fixture(record()), a=f.tab(), b=f.tab();
  const first=record('M1');first.data.lighting.led='8';
  await a.saveAudit(first,{expectedMutationId:'M0'});
  const attempt=record('M2');attempt.data.waterWaste.hasHydraulics='Sim';
  await assert.rejects(b.saveAudit(attempt,{expectedMutationId:'M0'}));
  const resolved=await a.acknowledgeLocalConflict('AUDIT-FICTICIA','M1');
  assert.equal(resolved.acknowledged,1);
  assert.equal(resolved.remainsBlocked,false);
  assert.equal(f.stored().data.lighting.led,'8');
  assert.equal(f.stored().data.waterWaste.hasHydraulics,'Não');
  assert.equal(f.stored().syncState,'PENDING');
  assert.equal(f.stored().localConcurrentConflict,false);
  assert.equal(f.conflicts()[0].resolutionState,'ACKNOWLEDGED');
  assert.equal(f.conflicts()[0].remoteSnapshot.data.waterWaste.hasHydraulics,'Sim');
  assert.equal(f.conflicts()[0].localSnapshot.data.lighting.led,'8');
});

test('reconhecimento requer a mutacao atualmente persistida', async () => {
  const f=fixture(record()), a=f.tab(), b=f.tab();
  await a.saveAudit(record('M1'),{expectedMutationId:'M0'});
  await assert.rejects(b.saveAudit(record('M2'),{expectedMutationId:'M0'}));
  await assert.rejects(a.acknowledgeLocalConflict('AUDIT-FICTICIA','M0'));
  assert.equal(f.stored().syncState,'CONFLICT');
  assert.equal(f.conflicts()[0].resolutionState,'UNRESOLVED');
});

test('conflito remoto independente continua bloqueado após reconhecimento local', async () => {
  const f=fixture(record()), a=f.tab(), b=f.tab();
  await a.saveAudit(record('M1'),{expectedMutationId:'M0'});
  await assert.rejects(b.saveAudit(record('M2'),{expectedMutationId:'M0'}));
  f.tables.conflicts.set('OUTRO-CONFLITO-FICTICIO',{
    conflictId:'OUTRO-CONFLITO-FICTICIO',
    sourceAuditId:'AUDIT-FICTICIA',
    reason:'REMOTE_NEWER',resolutionState:'UNRESOLVED'
  });
  const resolved=await a.acknowledgeLocalConflict('AUDIT-FICTICIA','M1');
  assert.equal(resolved.remainsBlocked,true);
  assert.equal(f.stored().syncState,'CONFLICT');
  assert.equal(f.conflicts().filter(item => item.resolutionState==='UNRESOLVED').length,1);
});

test('historico possui comparacao e confirmacao explicita sem mesclar dados', () => {
  const source=read('audit-app.js');
  assert.match(source,/data-conflict-current/);
  assert.match(source,/data-conflict-attempt/);
  assert.match(source,/data-conflict-ack/);
  assert.match(source,/AUDIT_STORAGE\.acknowledgeLocalConflict/);
  assert.match(source,/sem mesclagem automática/);
  assert.match(source,/record\.syncState === 'CONFLICT'/);
});
