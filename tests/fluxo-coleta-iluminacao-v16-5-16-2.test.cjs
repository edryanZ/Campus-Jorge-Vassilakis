'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');
const clone = value => JSON.parse(JSON.stringify(value));
function moduleFrom(name, variable, bindings = {}) {
  return new Function(...Object.keys(bindings), 'globalThis', read(name) + '\nreturn ' + variable + ';')(...Object.values(bindings), {});
}
const DATA = moduleFrom('audit-data.js', 'AUDIT_DATA', {CAMPUS_DATA:{blocks:[
  {id:'bloco-teste',label:'Bloco fictício',rooms:[{id:'mapa-teste',number:1,name:'DADO FICTÍCIO PARA TESTE',category:'classroom'}]}
]},console:{warn(){},error(){}}});
const VALIDATION = moduleFrom('audit-validation.js', 'AUDIT_VALIDATION');
const CORE = moduleFrom('audit-sync-core.js', 'AUDIT_SYNC_CORE');
function extract(start,end){
  const code=read('audit-app.js'), a=code.indexOf(start), b=code.indexOf(end,a);
  assert.ok(a>=0 && b>a, start);
  return code.slice(a,b);
}
function fixture(options={}){
  const alerts=[], saved=[], updates=[], callbacks=new Map();
  const makeControl=(value='')=>({value,checked:false,validity:{badInput:false},isConnected:true,addEventListener(){},focus(){}});
  let markup='', controls=new Map(), buttons=new Map(), confirmation=null;
  const form={
    addEventListener(name,cb){callbacks.set(name,cb)},
    querySelector(sel){
      if(sel==='[data-review-confirm]')return confirmation;
      const name=sel.match(/^\[name="([^"]+)"\]$/)?.[1];return controls.get(name)||null;
    },
    querySelectorAll(sel){return sel==='input[type="number"]'?[...controls.values()].filter(c=>c.type==='number'):[]}
  };
  const content={
    get innerHTML(){return markup},
    set innerHTML(html){
      markup=html;controls=new Map();buttons=new Map();callbacks.clear();
      for(const m of html.matchAll(/<(input|select|textarea)\b[^>]*\bname="([^"]+)"[^>]*>/g)){
        const c=makeControl();c.name=m[2];c.type=m[0].match(/type="([^"]+)"/)?.[1];controls.set(m[2],c);
      }
      confirmation=html.includes('data-review-confirm')?makeControl():null;
      if(confirmation)confirmation.checked=/data-review-confirm[^>]*\bchecked\b/.test(html);
      for(const name of ['prev','next','complete','evidence','done','add-nc']){
        if(html.includes('data-'+name))buttons.set('[data-'+name+']',makeControl());
      }
    },
    querySelector(sel){if(sel==='#auditForm')return markup.includes('id="auditForm"')?form:null;return form.querySelector(sel)||buttons.get(sel)||null},
    querySelectorAll(){return []}
  };
  const remote={configured:!!options.online,async syncAudit(record){
    if(options.remoteFailure)throw Error('Falha fictícia de rede');
    return {synced:true,audit:{...clone(record),syncState:'SYNCED'}};
  }};
  const storage={async saveAudit(record){if(options.saveFailure)throw Error('Falha fictícia de gravação');saved.push(clone(record))}};
  const FormDataMock=class{entries(){return [...controls].map(([k,c])=>[k,c.value])}};
  const bindings={AUDIT_DATA:DATA,AUDIT_VALIDATION:VALIDATION,AUDIT_SYNC_CORE:CORE,AUDIT_REMOTE:remote,AUDIT_STORAGE:storage,content,
    window:{alert:m=>alerts.push(m),dispatchEvent:e=>updates.push(e.type)},navigator:{onLine:!!options.online},
    FormData:FormDataMock,CSS:{escape:s=>s},structuredClone:clone,Event:class{constructor(type){this.type=type}},
    uid:(()=>{let i=0;return p=>p+'-FICTICIO-'+(++i)})(),now:()=> '2026-12-07T18:00:00Z',
    escapeHtml:v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'),
    statusLabel:x=>x,syncLabel:x=>x,closeModal(){},showLocalSaveError(){},storeEvidence(){},addNonConformity(){},
    scheduleSave(){},markDirty(){},title:{},environmentLabel:{},saveState:{},modal:{hidden:false}};
  const code=[
    'let audit, environment, stepIndex=0, localEditingBlockedId=null, isDirty=false, completionInFlight=false, editorUserId="AUDITOR-FICTICIO";',
    'const evidenceSaveFinished=Promise.resolve(), localSaveQueue=Promise.resolve(), persistedMutations=new Map();',
    extract('  function createAudit(', '  async function openAudit('),
    extract('  function renderStep()', '  function addNonConformity()'),
    extract('  async function completeAudit()', '  const auditStatusLabels'),
    'return {start(mapId,correction=null){environment=AUDIT_DATA.getEnvironmentByMapId(mapId);audit=createAudit(environment,editorUserId,correction);audit.status="IN_PROGRESS";stepIndex=0;renderStep();},resume(record){audit=record;environment=AUDIT_DATA.getEnvironment(record.environmentId);stepIndex=record.currentStep;renderStep();},navigate,completeAudit,state:()=>({audit,stepIndex}),html:()=>content.innerHTML};'
  ].join('\n');
  const app=new Function(...Object.keys(bindings),code)(...Object.values(bindings));
  function fill(values){for(const [name,value] of Object.entries(values)){const control=controls.get(name);assert.ok(control,name);control.value=value;callbacks.get('input')({target:control})}}
  function confirm(){assert.ok(confirmation);confirmation.checked=true;callbacks.get('change')({target:confirmation})}
  function start(){app.start('mapa-teste');fill({inspector:'DADO FICTÍCIO PARA TESTE'});app.navigate(1)}
  function lamps(){fill({total:'10',led:'6',fluorescent:'4',other:'0',working:'9',defective:'1'});confirm();app.navigate(1)}
  return {app,fill,confirm,start,lamps,alerts,saved,updates,saveState:bindings.saveState};
}
test('seleção de sala, três telas, gravação e indicador usam o mesmo registro',async()=>{
  const f=fixture();f.start();
  assert.match(f.app.html(),/Etapa 2 de 3/);assert.doesNotMatch(f.app.html(),/name="hasAC"|name="computadores"/);
  f.lamps();assert.match(f.app.html(),/Concluir coleta/);assert.match(f.app.html(),/Fotografia \(opcional\)/);
  await f.app.completeAudit();assert.equal(f.saved.length,1);
  const result=f.saved[0];assert.equal(result.status,'COMPLETED');assert.equal(result.collectionScope,'lighting');
  assert.equal(result.environmentId,'BLOCO-TESTE-SALA-1');assert.equal(result.isPublic,false);
  assert.equal(result.data.airConditioning,undefined);assert.equal(result.data.lighting.led,'6');
  const insights=moduleFrom('campus-insights.js','CAMPUS_INSIGHTS',{
    document:{getElementById:()=>null},window:{addEventListener(){}}
  });
  const metrics=insights.summarizeLighting([result]);assert.equal(metrics.ledShare,60);assert.equal(metrics.workingShare,90);
});
test('erro numérico bloqueia avanço; edição invalida revisão anterior',()=>{
  const f=fixture();f.start();f.fill({total:'2',led:'3'});f.confirm();f.app.navigate(1);
  assert.equal(f.app.state().stepIndex,1);assert.ok(f.alerts.length);
  f.fill({led:'2'});assert.equal(f.app.state().audit.reviewedSteps.lighting,false);
});
test('conclusão sem revisão retorna ao levantamento e mantém rascunho',async()=>{
  const f=fixture();f.start();f.fill({total:'10',led:'6',fluorescent:'4',other:'0',working:'9',defective:'1'});
  f.app.navigate(1);await f.app.completeAudit();assert.equal(f.saved.length,0);assert.equal(f.app.state().stepIndex,1);
  assert.equal(f.app.state().audit.currentStep,1);assert.equal(f.app.state().audit.status,'IN_PROGRESS');
});
test('rascunho reaberto preserva posição, contagens e escopo',()=>{
  const f=fixture();f.start();f.fill({total:'10',led:'6'});const draft=clone(f.app.state().audit);
  const g=fixture();g.app.resume(draft);assert.match(g.app.html(),/Etapa 2 de 3/);
  g.fill({fluorescent:'4'});assert.equal(g.app.state().audit.data.lighting.total,'10');assert.equal(g.app.state().audit.data.lighting.led,'6');
});
test('registro legado e sua retificação não perdem etapas',()=>{
  const f=fixture();f.app.start('mapa-teste',{auditId:'ANTIGO',reason:'DADO FICTÍCIO PARA TESTE'});
  assert.match(f.app.html(),/Etapa 1 de 9/);
  assert.equal(f.app.state().audit.collectionScope,undefined);
});
test('falha de armazenamento impede conclusão',async()=>{
  const f=fixture({saveFailure:true});f.start();f.lamps();await f.app.completeAudit();
  assert.equal(f.app.state().audit.status,'IN_PROGRESS');assert.equal(f.saved.length,0);assert.ok(f.alerts.length);
});
test('falha de rede preserva conclusão local e informa pendência',async()=>{
  const f=fixture({online:true,remoteFailure:true});f.start();f.lamps();await f.app.completeAudit();
  assert.equal(f.saved[0].status,'COMPLETED');assert.match(f.saveState.textContent,/erro de sincronização/);
});
test('confirmação simulada do servidor mantém escopo e registro privado',async()=>{
  const f=fixture({online:true});f.start();f.lamps();await f.app.completeAudit();
  assert.equal(f.app.state().audit.syncState,'SYNCED');assert.equal(f.app.state().audit.collectionScope,'lighting');
  assert.equal(f.app.state().audit.isPublic,false);
});
