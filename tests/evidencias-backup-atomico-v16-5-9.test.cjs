'use strict';
// Todos os dados são fictícios; nenhum teste conecta ao Supabase real.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const read = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

function fixture(initial = null) {
  const maps = {
    audits: new Map(initial ? [[initial.auditId, structuredClone(initial)]] : []),
    evidence: new Map(), conflicts: new Map(), meta: new Map()
  };
  let failPhoto = false, seq = 0;
  const keys = {audits:'auditId',evidence:'evidenceId',conflicts:'conflictId',meta:'key'};
  const db = {
    transaction(names, mode) {
      const allowed = Array.isArray(names) ? names : [names];
      const copied = Object.fromEntries(allowed.map(name => [name,
        new Map([...maps[name]].map(([key,value]) => [key,structuredClone(value)]))]));
      let pending=0, ended=false, aborted=false;
      const tx={
        error:null, oncomplete:null, onabort:null,
        abort(error) { if(aborted)return; aborted=true;tx.error=error||Error('Transação de teste abortada');tx.onabort?.(); },
        objectStore(name) {
          assert.ok(allowed.includes(name),'store fora da transação');
          const table=copied[name];
          const key=keys[name];
          function enqueue(operation) {
            const request={};
            ++pending;
            queueMicrotask(() => {
              if(aborted) return;
              try {request.result=operation();request.onsuccess?.();}
              catch(error) {request.error=error;request.onerror?.();if(!aborted)tx.abort(error);}
              --pending;
              finish();
            });
            return request;
          }
          return {
            get(id){return enqueue(()=>structuredClone(table.get(id)))},
            getAll(){return enqueue(()=>[...table.values()].map(x=>structuredClone(x)))},
            add(row){return enqueue(()=>{
              if(name==='evidence'&&failPhoto)throw Object.assign(Error('Sem espaço para foto'),{name:'QuotaExceededError'});
              if(table.has(row[key]))throw Error('Duplicata');
              table.set(row[key],structuredClone(row));return row[key];
            })},
            put(row){return enqueue(()=>{table.set(row[key],structuredClone(row));return row[key];})}
          };
        }
      };
      function finish(){
        queueMicrotask(()=>{
          if(ended||aborted||pending)return;
          ended=true;
          if(mode!=='readonly')for(const name of allowed)maps[name]=copied[name];
          tx.oncomplete?.();
        });
      }
      finish();
      return tx;
    }
  };
  const indexedDB={
    open(){const req={result:db};queueMicrotask(()=>req.onsuccess?.());return req;}
  };
  const context={indexedDB,Blob,crypto:{randomUUID:()=>String(++seq)},
    console,structuredClone,queueMicrotask,Date,Math,
    AUDIT_DATA:{STATUS:{COMPLETED:'COMPLETED'}}};
  vm.runInNewContext(read('audit-sync-core.js'),context);
  vm.runInNewContext(read('audit-storage.js'),context);
  function backup() {
    const status={textContent:''},button={disabled:false,addEventListener(){}};
    const ui={getElementById(id){return id==='auditBackupStatus'?status:button}};
    const global={document:ui, Blob, TextEncoder, Uint32Array,DataView,ArrayBuffer,
      AUDIT_REMOTE:{
        async getAccess(){return{canAudit:true,userId:'USUARIO-FICTICIO',admin:false}},
        async sessionUser(){return{id:'USUARIO-FICTICIO'}}
      },AUDIT_STORAGE:context.AUDIT_STORAGE,navigator:{onLine:true},
      console,Date,structuredClone};
    vm.runInNewContext(read('audit-backup.js'),global);
    return {module:global.AUDIT_BACKUP,status};
  }
  return {
    storage:context.AUDIT_STORAGE,maps,backup,
    failPhoto(v){failPhoto=v;},
    getAudit(){return structuredClone(maps.audits.get('AUDIT-FICTICIA'))},
    getEvidence(id='FOTO-FICTICIA'){return structuredClone(maps.evidence.get(id))}
  };
}
function audit(revision='M0') {
  return {auditId:'AUDIT-FICTICIA',environmentId:'SALA-FICTICIA',status:'IN_PROGRESS',
    ownerId:'USUARIO-FICTICIO',mutationId:revision,serverRevision:1,
    evidenceIds:[],reviewedSteps:{},data:{lighting:{total:'2'}},syncState:'PENDING'};
}
function photo(id='FOTO-FICTICIA'){
  const blob=new Blob([new Uint8Array([1,2,3,4,5])],{type:'image/jpeg'});
  return {evidenceId:id,auditId:'AUDIT-FICTICIA',description:'DADO FICTÍCIO PARA TESTE',
    mimeType:'image/jpeg',size:blob.size,blob,syncState:'PENDING'};
}
function archiveManifest(archive) {
  return archive.arrayBuffer().then(buffer=>{
    const bytes=new Uint8Array(buffer),view=new DataView(buffer);
    assert.equal(view.getUint32(0,true),0x04034b50);
    const nameLength=view.getUint16(26,true),size=view.getUint32(22,true);
    assert.equal(new TextDecoder().decode(bytes.slice(30,30+nameLength)),'manifest.json');
    return JSON.parse(new TextDecoder().decode(bytes.slice(30+nameLength,30+nameLength+size)));
  });
}

test('foto e ID são salvos em uma única transação, com conteúdo correto',async()=>{
  const f=fixture(audit());
  const next=audit('M1');next.evidenceIds=['FOTO-FICTICIA'];
  await f.storage.saveEvidenceWithAudit(next,photo(),{expectedMutationId:'M0'});
  assert.equal(f.getAudit().mutationId,'M1');
  assert.deepEqual([...f.getAudit().evidenceIds],['FOTO-FICTICIA']);
  assert.equal(f.getEvidence().blob.size,5);
  assert.deepEqual([...new Uint8Array(await f.getEvidence().blob.arrayBuffer())],[1,2,3,4,5]);
});
test('falha ao armazenar bytes reverte também o vínculo na auditoria',async()=>{
  const f=fixture(audit());f.failPhoto(true);
  const next=audit('M1');next.evidenceIds=['FOTO-FICTICIA'];
  await assert.rejects(f.storage.saveEvidenceWithAudit(next,photo(),{expectedMutationId:'M0'}));
  assert.deepEqual([...f.getAudit().evidenceIds],[]);
  assert.equal(f.getEvidence(),undefined);
});
test('uma aba desatualizada preserva a foto como conflito sem anexá-la à principal',async()=>{
  const f=fixture(audit());
  await f.storage.saveAudit(audit('M1'),{expectedMutationId:'M0'});
  const stale=audit('M2');stale.evidenceIds=['FOTO-FICTICIA'];
  await assert.rejects(f.storage.saveEvidenceWithAudit(stale,photo(),{expectedMutationId:'M0'}),
    err=>err.code==='LOCAL_CONCURRENT_EDIT');
  assert.deepEqual([...f.getAudit().evidenceIds],[]);
  assert.equal(f.getAudit().syncState,'CONFLICT');
  assert.equal(f.getEvidence().syncState,'CONFLICT');
  const conflict=[...f.maps.conflicts.values()][0];
  assert.equal(conflict.remoteSnapshot.evidenceIds[0],'FOTO-FICTICIA');
  assert.equal(conflict.evidenceManifest[0].evidenceId,'FOTO-FICTICIA');
});
test('foto com identificador repetido não sobrescreve a foto original',async()=>{
  const f=fixture(audit());
  const first=audit('M1');first.evidenceIds=['FOTO-FICTICIA'];
  await f.storage.saveEvidenceWithAudit(first,photo(),{expectedMutationId:'M0'});
  const second=audit('M2');second.evidenceIds=['FOTO-FICTICIA'];
  await assert.rejects(f.storage.saveEvidenceWithAudit(second,photo(),{expectedMutationId:'M1'}));
  assert.equal(f.getAudit().mutationId,'M1');
  assert.equal(f.getEvidence().blob.size,5);
});
test('não cria foto em auditoria concluída',async()=>{
  const completed=audit();completed.status='COMPLETED';
  const f=fixture(completed),next=audit('M1');next.evidenceIds=['FOTO-FICTICIA'];
  await assert.rejects(f.storage.saveEvidenceWithAudit(next,photo(),{expectedMutationId:'M0'}));
  assert.equal(f.getEvidence(),undefined);
});
test('backup identifica ID de fotografia sem registro e marca arquivo parcial',async()=>{
  const item=audit();item.evidenceIds=['FOTO-FICTICIA'];
  const f=fixture(item);
  const {archive,missingPhotos,missingRecords}=await f.backup().module.collect();
  assert.equal(missingPhotos,1);assert.equal(missingRecords,1);
  const manifest=await archiveManifest(archive);
  assert.equal(manifest.incomplete,true);
  assert.equal(manifest.missingLocalEvidenceRecordCount,1);
  assert.equal(manifest.evidence[0].evidenceId,'FOTO-FICTICIA');
  assert.equal(manifest.evidence[0].hasLocalPhoto,false);
});
test('backup intacto contém referência, metadados e bytes da fotografia',async()=>{
  const f=fixture(audit());
  const item=audit('M1');item.evidenceIds=['FOTO-FICTICIA'];
  await f.storage.saveEvidenceWithAudit(item,photo(),{expectedMutationId:'M0'});
  const result=await f.backup().module.collect();
  assert.equal(result.photoCount,1);assert.equal(result.missingPhotos,0);
  const manifest=await archiveManifest(result.archive);
  assert.equal(manifest.incomplete,false);
  assert.equal(manifest.evidence[0].hasLocalPhoto,true);
});
test('evidência com auditoria divergente bloqueia a exportação',async()=>{
  const item=audit();item.evidenceIds=['FOTO-FICTICIA'];
  const f=fixture(item);
  f.maps.evidence.set('FOTO-FICTICIA',{...photo(),auditId:'OUTRO-AMBIENTE-FICTICIO'});
  await assert.rejects(f.backup().module.collect(),/auditoria incorreta/);
});
test('backup exige snapshot único de auditorias, evidências e conflitos',async()=>{
  const f=fixture(audit());const storage=f.storage;
  const snapshot=await storage.readBackupSnapshot();
  assert.ok(Array.isArray(snapshot.audits));
  assert.ok(Array.isArray(snapshot.evidence));
  assert.ok(Array.isArray(snapshot.conflicts));
  const result=await f.backup().module.collect();
  assert.equal(result.auditCount,1);
});
test('sincronização não envia foto órfã ou com estado CONFLICT',async()=>{
  const r=read('audit-remote.js');
  const start=r.indexOf('  async function syncEvidenceForAudit(');
  const end=r.indexOf('  async function preserveConflict(',start);
  assert.ok(start>0&&end>start);
  let uploaded=0;
  const evidence=[
    {...photo('FOTO-VALIDA'),evidenceId:'FOTO-VALIDA',syncState:'SYNCED',remoteVerifiedAt:'2026-12-01T20:00:00Z'},
    {...photo('FOTO-ORFA'),evidenceId:'FOTO-ORFA',syncState:'PENDING'},
    {...photo('FOTO-CONFLITO'),evidenceId:'FOTO-CONFLITO',syncState:'CONFLICT'}
  ];
  const storage={
    async getAudit(){return{...audit(),evidenceIds:['FOTO-VALIDA','FOTO-CONFLITO','FOTO-AUSENTE']}},
    async listEvidenceByAudit(){return evidence},
    async saveEvidence(){}
  };
  const sync=new Function('AUDIT_STORAGE','navigator','syncOneEvidence','now',
    r.slice(start,end)+'return syncEvidenceForAudit;')(
    storage,{onLine:true},async()=>{uploaded++},()=>new Date().toISOString());
  const items=await sync('AUDIT-FICTICIA','USUARIO-FICTICIO');
  assert.equal(uploaded,0);
  assert.equal(items.length,3);
  assert.equal(items.filter(x=>x.syncState==='ERROR').length,2);
});
test('proteção de fotos está ligada ao editor, não ao salvamento em duas etapas',()=>{
  const app=read('audit-app.js');
  assert.match(app,/AUDIT_STORAGE\.saveEvidenceWithAudit\(snapshot, evidence/);
  assert.match(app,/linkedInEditor && !committed/);
  assert.ok(!app.slice(app.indexOf('  async function storeEvidence'),app.indexOf('  function showLocalSaveError'))
    .includes('AUDIT_STORAGE.saveEvidence('));
});

test('foto remota recuperada preenche apenas ID sem Blob, conservando os metadados locais',async()=>{
  const record=audit();record.evidenceIds=['FOTO-FICTICIA'];
  const f=fixture(record);
  f.maps.evidence.set('FOTO-FICTICIA',{
    evidenceId:'FOTO-FICTICIA',auditId:'AUDIT-FICTICIA',
    description:'DADO FICTÍCIO PARA TESTE ORIGINAL',syncState:'ERROR'
  });
  const saved=await f.storage.saveRecoveredEvidence({
    auditId:'AUDIT-FICTICIA',ownerId:'USUARIO-FICTICIO',evidenceId:'FOTO-FICTICIA',
    blob:photo().blob,sha256:'abc',storagePath:'USUARIO-FICTICIO/AUDIT-FICTICIA/FOTO-FICTICIA/abc.jpg'
  });
  assert.equal(saved.saved,true);
  assert.equal(f.getEvidence().description,'DADO FICTÍCIO PARA TESTE ORIGINAL');
  assert.equal(f.getEvidence().blob.size,5);
  assert.equal(f.getEvidence().syncState,'SYNCED');
  assert.deepEqual([...f.getAudit().evidenceIds],['FOTO-FICTICIA']);
});
test('nunca substitui Blob existente ao recuperar uma fotografia',async()=>{
  const record=audit();record.evidenceIds=['FOTO-FICTICIA'];
  const f=fixture(record);
  const old={...photo(),blob:new Blob([new Uint8Array([6,7,8])])};
  f.maps.evidence.set('FOTO-FICTICIA',old);
  const result=await f.storage.saveRecoveredEvidence({
    auditId:'AUDIT-FICTICIA',ownerId:'USUARIO-FICTICIO',evidenceId:'FOTO-FICTICIA',
    blob:photo().blob,sha256:'abc'
  });
  assert.equal(result.saved,false);
  assert.deepEqual([...new Uint8Array(await f.getEvidence().blob.arrayBuffer())],[6,7,8]);
});
test('recuperacao de foto requer vinculo de ID e proprietário válidos',async()=>{
  const f=fixture(audit());
  await assert.rejects(f.storage.saveRecoveredEvidence({
    auditId:'AUDIT-FICTICIA',ownerId:'USUARIO-FICTICIO',evidenceId:'FOTO-FICTICIA',
    blob:photo().blob
  }));
  const withPhoto=audit();withPhoto.evidenceIds=['FOTO-FICTICIA'];
  f.maps.audits.set('AUDIT-FICTICIA',withPhoto);
  await assert.rejects(f.storage.saveRecoveredEvidence({
    auditId:'AUDIT-FICTICIA',ownerId:'OUTRA-CONTA-FICTICIA',evidenceId:'FOTO-FICTICIA',
    blob:photo().blob
  }));
  assert.equal(f.getEvidence(),undefined);
});
test('download autenticado de foto usa SHA-256 e vínculo canônico',async()=>{
  const source=read('audit-remote.js');
  const begin=source.indexOf('  async function recoverMissingEvidence(');
  const end=source.indexOf('  async function preserveConflict(',begin);
  assert.ok(begin>=0&&end>begin);
  const hash='a'.repeat(64),path='USUARIO-FICTICIO/AUDIT-FICTICIA/FOTO-FICTICIA/'+hash+'.jpg';
  let user='USUARIO-FICTICIO',downloaded=0,saved=0;
  const client={
    from(){
      return{select(){return{eq(){return{async in(){
        return{data:[{id:'FOTO-FICTICIA',audit_id:'AUDIT-FICTICIA',
          owner_id:'USUARIO-FICTICIO',storage_path:path,size_bytes:5,
          content_sha256:hash,mime_type:'image/jpeg'}],error:null};
      }}}}}};
    },
    storage:{from(){return{async download(){downloaded++;return{data:photo().blob,error:null}}}}}
  };
  const storage={
    async getAudit(){const a=audit();a.evidenceIds=['FOTO-FICTICIA'];return a},
    async listEvidenceByAudit(){return[]},
    async saveRecoveredEvidence(){saved++;return{saved:true}}
  };
  const make=new Function('client','navigator','sessionUser','getAccess','AUDIT_STORAGE',
    'AUDIT_SYNC_CORE','config','sha256','dispatch','Blob',
    source.slice(begin,end)+'return recoverMissingEvidence;');
  const fn=make(client,{onLine:true},async()=>({id:user}),
    async()=>({canAudit:true,userId:user,offline:false}),storage,
    {storagePath:(_u,_a,_id,digest)=>path.replace(hash,digest)}, {},async()=>hash,()=>{},Blob);
  const result=await fn('AUDIT-FICTICIA');
  assert.equal(result.recovered,1);
  assert.equal(downloaded,1);
  assert.equal(saved,1);
});
test('hash divergente impede gravar arquivo baixado',async()=>{
  const source=read('audit-remote.js');
  const begin=source.indexOf('  async function recoverMissingEvidence(');
  const end=source.indexOf('  async function preserveConflict(',begin);
  const hash='a'.repeat(64);
  let saved=0;
  const client={
    from(){return{select(){return{eq(){return{async in(){return{error:null,data:[{
      id:'FOTO-FICTICIA',audit_id:'AUDIT-FICTICIA',owner_id:'USUARIO-FICTICIO',
      storage_path:'PATH-FICTICIO',size_bytes:5,content_sha256:hash,mime_type:'image/jpeg'
    }]}}}}}}}},
    storage:{from(){return{async download(){return{data:photo().blob,error:null}}}}}
  };
  const storage={
    async getAudit(){const a=audit();a.evidenceIds=['FOTO-FICTICIA'];return a},
    async listEvidenceByAudit(){return[]},
    async saveRecoveredEvidence(){saved++;return{saved:true}}
  };
  const fn=new Function('client','navigator','sessionUser','getAccess','AUDIT_STORAGE',
    'AUDIT_SYNC_CORE','config','sha256','dispatch','Blob',
    source.slice(begin,end)+'return recoverMissingEvidence;')(
    client,{onLine:true},async()=>({id:'USUARIO-FICTICIO'}),
    async()=>({canAudit:true,userId:'USUARIO-FICTICIO',offline:false}),storage,
    {storagePath:()=> 'PATH-FICTICIO'},{},async()=> 'b'.repeat(64),()=>{},Blob
  );
  const result=await fn('AUDIT-FICTICIA');
  assert.equal(saved,0);
  assert.equal(result.errors.length,1);
});
test('recuperação na interface requer confirmação humana antes de download',()=>{
  const app=read('audit-app.js');
  assert.match(app,/data-recover-photos/);
  assert.match(app,/AUDIT_REMOTE\.recoverMissingEvidence/);
  assert.match(app,/consumir internet móvel/);
});
