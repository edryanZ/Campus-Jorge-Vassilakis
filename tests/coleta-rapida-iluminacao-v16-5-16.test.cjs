const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const ctx = vm.createContext({console, CAMPUS_DATA:{blocks:[]}});
for (const p of ['audit-data.js','audit-validation.js','audit-sync-core.js'])
  vm.runInContext(fs.readFileSync(path.join(__dirname,'..',p),'utf8'),ctx);
const v=ctx.AUDIT_VALIDATION, d=ctx.AUDIT_DATA, s=ctx.AUDIT_SYNC_CORE;
const fixture = () => ({collectionScope:'lighting', data:{identification:{inspector:'DADO FICTÍCIO PARA TESTE',date:'2026-12-07'},lighting:{total:'10',led:'6',fluorescent:'4',other:'0',working:'9',defective:'1'}},reviewedSteps:{lighting:true},nonConformities:[]});
test('escopo novo tem três etapas; legado mantém nove',()=>{
  assert.equal(d.stepsFor(fixture()).length,3); assert.equal(d.stepsFor({}).length,9);
  assert.equal(v.review(fixture()).valid,true); const old=fixture(); delete old.collectionScope;
  assert.equal(v.review(old).valid,false);
});
test('total ausente e quantidades incoerentes são rejeitados',()=>{
  for(const change of [{total:''},{total:'-1'},{led:'11'},{working:'8'},{other:'1'}]){
    const x=fixture(); Object.assign(x.data.lighting,change); assert.equal(v.review(x).valid,false);
  }
});
test('campo desconhecido exige observação sem virar zero',()=>{
  const x=fixture(); x.data.lighting.working=''; assert.equal(v.review(x).valid,false);
  x.data.lighting.notes='Funcionamento não verificado.'; assert.equal(v.review(x).valid,true);
  assert.equal(x.data.lighting.working,'');
});
test('ambiente sem lâmpadas pode ter zero conferido',()=>{
  const x=fixture(); for(const key of Object.keys(x.data.lighting))x.data.lighting[key]='0';
  assert.equal(v.review(x).valid,true);
});
test('revisão e identificação continuam obrigatórias',()=>{
  const x=fixture(); x.reviewedSteps.lighting=false; assert.equal(v.review(x).valid,false);
  const y=fixture(); y.data.identification.inspector=''; assert.equal(v.review(y).valid,false);
});
test('payload público identifica escopo sem expor observações privadas',()=>{
  const x=fixture(); x.data.lighting.notes='Privado';
  const p=s.publicPayload(x); assert.equal(p.collectionScope,'lighting');
  assert.equal(p.data.lighting.notes,undefined); assert.equal(p.data.identification,undefined);
});
test('retificação inválida permanece bloqueada',()=>{
  const x=fixture(); x.auditId='AUDIT-X'; x.correctionOfAuditId='AUDIT-X'; x.correctionReason='motivo inválido';
  assert.equal(v.review(x).valid,false);
});
