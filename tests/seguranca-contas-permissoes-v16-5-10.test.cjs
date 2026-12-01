'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
function extract(src,a,b) {
  const start=src.indexOf(a),end=src.indexOf(b,start);
  assert.ok(start>=0 && end>start,'trecho do código encontrado');
  return src.slice(start,end);
}
function privateFixture(opts={}) {
  const script=extract(read('audit-app.js'),
    '  // Primeiro ocultar TODAS as superfícies privadas',
    '\n  signOutButton.addEventListener');
  const pre=[
    "let historyRequestId=1,centerRequestId=2,editGeneration=0,isDirty=true;",
    "let centerSearchTimer=null,saveTimer=null;",
    "let audit=opts.noEditor?null:{auditId:'AUDIT-FICTICIA',mutationId:'M1',status:'IN_PROGRESS',data:{identification:{inspector:'DADO FICTÍCIO PARA TESTE'}}};",
    "let editorUserId=opts.noEditor?null:'USUARIO-A',environment={environmentId:'SALA-FICTICIA'};",
    "let centerRecords=[1],centerIsAdmin=true,centerCanAudit=true,centerLoadNote='privado';",
    "const modal={hidden:false},centerModal={hidden:false},adminPanel={hidden:false},authModal={hidden:true};",
    "const content={children:['PRIVADO'],querySelector(){return{}},replaceChildren(){this.children=[]}};",
    "const centerResults={children:[1],replaceChildren(){this.children=[]}};",
    "const adminList={children:[1],replaceChildren(){this.children=[]}};",
    "const participationList={children:[1],replaceChildren(){this.children=[]}};",
    "const title={textContent:'PRIVADO'},environmentLabel={textContent:'PRIVADO'},saveState={textContent:'PRIVADO'};",
    "const authStatus={textContent:'PRIVADO',className:''},adminStatus={textContent:'PRIVADO'},participationStatus={textContent:'PRIVADO'};",
    "const document={body:{classList:{remove(){}}}},window={dispatchEvent(){}},Event=class{};",
    "const persistedMutations=new Map([['AUDIT-FICTICIA','M0']]);",
    "let privateShutdownPromise=null,quarantinedPrivateDraft=null,captures=0,saves=0,retries=0;",
    "const evidenceSaveFinished=opts.gate||Promise.resolve();",
    "function captureForm(){captures++;if(opts.failCapture)throw Error('Captura fictícia falhou');audit.data.identification.inspector='DADO FICTÍCIO PARA TESTE ATUALIZADO';}",
    "async function saveNow(){saves++;if(opts.failSave)throw Error('IndexedDB fictício falhou');isDirty=false;return {};}",
    "const AUDIT_DATA={STATUS:{COMPLETED:'COMPLETED'}};",
    "const AUDIT_STORAGE={async saveAudit(record,options){retries++;return record;}};"
  ].join('\n');
  const post="return {hide:hidePrivateEditorBeforeAccountChange,retry:retryQuarantinedDraft,state(){return{modal:modal.hidden,center:centerModal.hidden,admin:adminPanel.hidden,contents:content.children,adminItems:adminList.children,centerRows:centerRecords,captures,saves,retries,audit,quarantined:quarantinedPrivateDraft};}};";
  return new Function('opts',pre+script+post)(opts);
}
test('troca de conta oculta formulário/histórico/admin ANTES de esperar foto',async()=>{
  let release;const gate=new Promise(r=>release=r);
  const f=privateFixture({gate}),pending=f.hide(),state=f.state();
  assert.equal(state.modal,true);assert.equal(state.center,true);assert.equal(state.admin,true);
  assert.deepEqual(state.contents,[]);assert.deepEqual(state.centerRows,[]);
  assert.deepEqual(state.adminItems,[]);assert.equal(state.captures,1);
  release();await pending;
  assert.equal(f.state().saves,1);assert.equal(f.state().audit,null);
});
test('falha de gravação oculta UI e permite recuperar APENAS na conta original',async()=>{
  const f=privateFixture({failSave:true});
  await assert.rejects(f.hide(),/IndexedDB fictício falhou/);
  const state=f.state();
  assert.equal(state.modal,true);assert.equal(state.center,true);
  assert.equal(state.audit,null);assert.equal(state.quarantined.editorId,'USUARIO-A');
  assert.equal(await f.retry({id:'USUARIO-B'}),false);
  assert.equal(f.state().retries,0);
  assert.equal(await f.retry({id:'USUARIO-A'}),true);
  assert.equal(f.state().retries,1);assert.equal(f.state().quarantined,null);
});
test('erro de captura do formulário também oculta imediatamente',async()=>{
  const f=privateFixture({failCapture:true});
  await assert.rejects(f.hide(),/Captura fictícia/);
  assert.equal(f.state().modal,true);assert.deepEqual(f.state().contents,[]);
  assert.ok(f.state().quarantined);
});
test('dois eventos de troca de conta não duplicam a gravação',async()=>{
  let release;const gate=new Promise(r=>release=r);
  const f=privateFixture({gate});const first=f.hide(),second=f.hide();
  release();await Promise.all([first,second]);
  assert.equal(f.state().saves,1);assert.equal(f.state().captures,1);
});
test('a saída de um histórico sem editor remove cartões privados',async()=>{
  const f=privateFixture({noEditor:true});await f.hide();
  assert.equal(f.state().saves,0);assert.equal(f.state().center,true);
  assert.deepEqual(f.state().adminItems,[]);
});
function remoteFixture(opts={}) {
  const code=extract(read('audit-remote.js'),
    '  async function getAccess({ forceRefresh = false } = {})',
    '\n  async function requestAccount(');
  const pre=[
    "let userId=opts.otherUser?'USUARIO-B':'USUARIO-A',profileCalls=0;",
    "const query={abortSignal(){return this},async maybeSingle(){profileCalls++;if(opts.switchDuringRequest)userId='USUARIO-B';return{data:{active:!opts.revoked,role:'ADMIN',review_status:opts.revoked?'REJECTED':'APPROVED'},error:null};}};",
    "const client={from(){return{select(){return{eq(){return query}}}}}};",
    "const sessionUser=async()=>({id:userId});",
    "const verifiedAccess=new Map(),accessInFlight=new Map();",
    "if(opts.cached)verifiedAccess.set('USUARIO-A',{userId:'USUARIO-A',active:true,admin:true,canAudit:true,role:'ADMIN',reviewStatus:'APPROVED',checkedAt:Date.now()});",
    "const vals=new Map(),localStorage={getItem:k=>vals.get(k)||null,setItem:(k,v)=>vals.set(k,v)};",
    "const navigator={onLine:opts.online!==false};"
  ].join('\n');
  return new Function('opts',pre+code+'return {getAccess,getProfileCalls:()=>profileCalls};')(opts);
}
test('ADMIN em cache offline perde privilégios administrativos',async()=>{
  const f=remoteFixture({cached:true,online:false}),a=await f.getAccess();
  assert.equal(a.canAudit,true);assert.equal(a.offline,true);
  assert.equal(a.admin,false);assert.equal(a.role,'AUDITOR');
  assert.equal(f.getProfileCalls(),0);
});
test('cache offline de outra conta jamais concede autorização',async()=>{
  const a=await remoteFixture({cached:true,online:false,otherUser:true}).getAccess();
  assert.equal(a.canAudit,false);assert.equal(a.admin,false);
});
test('perfil revogado no servidor fica sem autorização',async()=>{
  const a=await remoteFixture({revoked:true}).getAccess({forceRefresh:true});
  assert.equal(a.canAudit,false);assert.equal(a.admin,false);
});
test('consulta de perfil iniciada antes da troca de conta é rejeitada',async()=>{
  await assert.rejects(remoteFixture({switchDuringRequest:true}).getAccess({forceRefresh:true}),/conta mudou/i);
});
test('bloqueios de respostas tardias e revalidação permanecem ligados',()=>{
  const app=read('audit-app.js'),remote=read('audit-remote.js');
  assert.match(app,/const serial = \+\+authEventSerial/);
  assert.match(app,/initialGeneration !== authGeneration/);
  assert.match(app,/recheckNeeded = accessRecoveryNeeded \|\| Boolean\(currentAccess\?\.canAudit\)/);
  assert.match(remote,/cancelScheduledSyncs/);
});
test('arquivos JavaScript de autenticação mantêm sintaxe válida',()=>{
  assert.doesNotThrow(()=>new Function(read('audit-app.js')));
  assert.doesNotThrow(()=>new Function(read('audit-remote.js')));
});

function authEventFixture(gate=Promise.resolve()) {
  const code=extract(read('audit-app.js'),
    '  // Login, logout, renovação de token e revogação',
    '\n  AUDIT_STORAGE.openDatabase()');
  const pre=[
    "let currentSessionUserId='USUARIO-A',authEventSerial=0,authGeneration=0;",
    "let currentAccess={canAudit:true},masks=0,revalidations=0,listener=null;",
    "const updates=[],authStatus={textContent:''};",
    "const AUDIT_REMOTE={onAuthStateChange(fn){listener=fn;}};",
    "async function hidePrivateEditorBeforeAccountChange(){masks++;await gate;}",
    "async function recoverTemporaryAccess(){revalidations++;}",
    "function setAuthState(user,msg,options){updates.push({id:user?.id||null,msg,options});return Promise.resolve();}"
  ].join('\n');
  const post="return {emit:(event,user)=>listener(event,user),state:()=>({updates,masks,revalidations,authEventSerial,currentSessionUserId})};";
  return new Function('gate',pre+code+post)(gate);
}
test('evento de troca de conta cancela retorno atrasado de uma sessão anterior',async()=>{
  let release;const gate=new Promise(r=>release=r);
  const f=authEventFixture(gate);
  const old=f.emit('SIGNED_OUT',null);
  const newer=f.emit('SIGNED_IN',{id:'USUARIO-B'});
  assert.equal(f.state().masks,2);
  release();await Promise.all([old,newer]);
  assert.deepEqual(f.state().updates.map(x=>x.id),['USUARIO-B']);
});
test('token renovado para a mesma conta revalida sem reabrir o editor',async()=>{
  const f=authEventFixture();
  await f.emit('TOKEN_REFRESHED',{id:'USUARIO-A'});
  assert.equal(f.state().revalidations,1);
  assert.equal(f.state().masks,0);
  assert.equal(f.state().updates.length,0);
});
