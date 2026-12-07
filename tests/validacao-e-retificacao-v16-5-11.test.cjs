'use strict';
// Cenários exclusivamente fictícios; não alteram registros do campus.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
function validator(){const ctx={};vm.runInNewContext(read('audit-validation.js'),ctx);return ctx.AUDIT_VALIDATION}
const base=()=>({
  auditId:'AUDIT-FICTICIA',status:'IN_PROGRESS',environmentId:'SALA-FICTICIA',
  data:{
    identification:{inspector:'DADO FICTÍCIO PARA TESTE',date:'2026-12-01'},
    lighting:{notes:'Quantidade ainda não avaliada; coleta de teste'},
    airConditioning:{hasAC:'Não'},equipment:{notes:'Sem avaliação numérica'},
    waterWaste:{hasHydraulics:'Não'},conditions:{naturalLight:'Adequado'},
    infrastructure:{notes:'Inspeção fictícia registrada'},
    review:{conclusion:'DADO FICTÍCIO PARA TESTE - conclusão'}
  },
  reviewedSteps:{
    lighting:true,airConditioning:true,equipment:true,waterWaste:true,
    conditions:true,infrastructure:true,nonConformities:true
  },nonConformities:[],evidenceIds:[]
});
function validate(p){return validator().review(p)}
const invalid=(record,part)=>{const result=validate(record);
  assert.equal(result.valid,false,'deveria bloquear conclusão');
  assert.ok(result.errors.some(e=>e.message.includes(part)),JSON.stringify(result.errors));};
test('coleta fictícia revisada, com justificativa de não medição, é válida',()=>{
  assert.equal(validate(base()).valid,true);
});
test('lâmpadas LED acima do total impedem a conclusão',()=>{
  const a=base();Object.assign(a.data.lighting,{total:'2',led:'9'});invalid(a,'ultrapassam o total');
});
test('soma total de tipos precisa bater quando os três tipos foram preenchidos',()=>{
  const a=base();Object.assign(a.data.lighting,{total:'5',led:'1',fluorescent:'1',other:'1'});
  invalid(a,'soma dos três tipos');
  a.data.lighting.other='3';assert.equal(validate(a).valid,true);
});
test('lâmpadas funcionando e defeituosas não podem superar o total',()=>{
  const a=base();Object.assign(a.data.lighting,{total:'4',working:'3',defective:'2'});
  invalid(a,'funcionando + defeituosas');
});
test('todos os campos de contagem bloqueiam negativos',()=>{
  const v=validator(),p=base();
  for(const [part,key] of [['identification','capacity'],['lighting','defective'],
    ['airConditioning','units'],['equipment','computadores']]) {
    p.data[part][key]='-3';
    assert.ok(v.sectionErrors(part,p.data[part]).some(x=>x.field===key),part+'.'+key);
    delete p.data[part][key];
  }
});
test('contagem fracionária, infinita e exponencial não é permitida',()=>{
  const v=validator();
  for(const value of ['1.5','Infinity','1e3','NaN','-1','4,3',-2.5]) {
    assert.ok(v.sectionErrors('equipment',{impressoras:value}).length,value);
  }
});
test('zero é diferente de campo em branco e pode ser registrado',()=>{
  const a=base();a.data.lighting={total:'0',led:'0',fluorescent:'0',other:'0',working:'0',defective:'0'};
  assert.equal(validate(a).valid,true);
  a.data.lighting={total:'',notes:'Não foi possível identificar a quantidade'};
  assert.equal(validate(a).valid,true);
});
test('ar-condicionado não pode ser NÃO com duas unidades nem SIM com zero',()=>{
  const a=base();a.data.airConditioning={hasAC:'Não',units:'2'};
  invalid(a,'marcou “Não”');a.data.airConditioning={hasAC:'Sim',units:'0'};
  invalid(a,'marcou “Sim”');
});
test('temperatura aberrante, lux negativos e dB negativos são rejeitados',()=>{
  const a=base();
  a.data.conditions={temperature:'-900',lux:'-15',noiseDb:'-5',source:'MEASURED'};
  assert.equal(validate(a).valid,false);
  const errors=validate(a).errors.map(e=>e.message).join(' | ');
  assert.match(errors,/Temperatura/);assert.match(errors,/Lux|Iluminância/);
  assert.match(errors,/Ruído/);
});
test('faixas de sanidade conferem unidades sem definir nota ambiental',()=>{
  const v=validator();
  assert.ok(v.sectionErrors('conditions',{temperature:'71'}).length);
  assert.ok(v.sectionErrors('conditions',{noiseDb:'201'}).length);
  assert.ok(v.sectionErrors('conditions',{lux:'200001'}).length);
  assert.equal(v.sectionErrors('conditions',{temperature:'-20',noiseDb:'50',lux:'400',source:'MEASURED'}).length,0);
});
test('medição e consumo estimado exigem indicação da fonte',()=>{
  const a=base();a.data.conditions={temperature:'35.4'};
  invalid(a,'fonte das medições');
  a.data.conditions.source='MEASURED';assert.equal(validate(a).valid,true);
  a.data.equipment={estimatedConsumption:'12.5'};
  invalid(a,'memória do cálculo');
  a.data.equipment.calculationBasis='DADO FICTÍCIO PARA TESTE - estimativa documentada';
  assert.equal(validate(a).valid,true);
});
test('valores numéricos inválidos não viram zero',()=>{
  const v=validator();for(const value of ['NaN','1e30','--3','1.2.3',null]) {
    const fields=value===null?{lux:'',source:'MEASURED'}:{lux:value,source:'MEASURED'};
    const result=v.sectionErrors('conditions',fields);
    assert.equal(result.length,value===null?0:1);
  }
});
test('etapas não revisadas impedem conclusão mesmo com dados numéricos válidos',()=>{
  const a=base();a.reviewedSteps.equipment=false;
  invalid(a,'Confirme a revisão');
});
test('dia impossível e prazo sugerido incorreto não são aceitos',()=>{
  const a=base();a.data.identification.date='2026-02-30';invalid(a,'data válida');
  a.data.identification.date='2026-12-01';
  a.nonConformities.push({description:'DADO FICTÍCIO PARA TESTE',suggestedDeadline:'2026-02-30'});
  invalid(a,'Prazo sugerido');
});
test('retificação exige vínculo e justificativa rastreável',()=>{
  const a=base();a.correctionOfAuditId='AUDITORIA-ANTIGA';a.correctionReason='';
  invalid(a,'Retificação');
  a.correctionReason='Correção fictícia de quantidade de lâmpadas';
  assert.equal(validate(a).valid,true);
  a.correctionOfAuditId=a.auditId;invalid(a,'Retificação');
});
test('nenhuma avaliação pode ser registrada sem informação ou justificativa',()=>{
  const a=base();a.data.equipment={};invalid(a,'registre ao menos um dado');
  a.data.equipment={outro:'Não avaliado'};invalid(a,'descreva nas Observações');
});
test('retificação gera outro ID e não copia respostas ou fotos do original',()=>{
  const src=read('audit-app.js'),start=src.indexOf('  function createAudit('),
    end=src.indexOf('  async function openAudit(',start);
  assert.ok(start>=0&&end>start);
  let sequence=0;const create=new Function('now','uid','AUDIT_DATA','AUDIT_REMOTE',
    src.slice(start,end)+'return createAudit;')(
      ()=> '2026-12-01T19:00:00.000Z',prefix=>prefix+'-FICTICIO-'+(++sequence),
      {STATUS:{DRAFT:'DRAFT'}},{configured:true});
  const target={environmentId:'SALA-FICTICIA'},reason='DADO FICTÍCIO PARA TESTE - correção';
  const next=create(target,'USUARIO-FICTICIO',{auditId:'AUDIT-FICTICIA',reason});
  assert.equal(next.correctionOfAuditId,'AUDIT-FICTICIA');
  assert.equal(next.correctionReason,reason);
  assert.notEqual(next.auditId,'AUDIT-FICTICIA');
  assert.deepEqual(next.evidenceIds,[]);assert.deepEqual(next.nonConformities,[]);
  assert.equal(next.data.identification.inspector,'');
  assert.equal(next.status,'DRAFT');
});
test('conclusão, avanço e sincronização consultam a mesma validação',()=>{
  const app=read('audit-app.js'),remote=read('audit-remote.js');
  assert.match(app,/AUDIT_VALIDATION\.sectionErrors\(step,\s*audit\.data\?\.\[step\]\)/);
  assert.match(app,/const validation = AUDIT_VALIDATION\.review\(audit\)/);
  assert.match(remote,/function validateCompletedAudit\(audit, shared = false\) \{/);
  assert.match(remote,/const result = AUDIT_VALIDATION\.review\(audit\)/);
  assert.match(remote,/validateCompletedAudit\(audit, true\)/);
  assert.match(remote,/validateCompletedAudit\(audit\);/);
});
test('retificação no histórico só é oferecida para original sincronizada',()=>{
  const src=read('audit-app.js');
  assert.match(src,/item\.status === 'COMPLETED' && item\.ownerId === owner/);
  assert.match(src,/item\.syncState === 'SYNCED'/);
  assert.match(src,/data-start-correction/);
  assert.match(src,/source\?\.status !== 'COMPLETED'/);
  assert.match(src,/correction && \(result\.resumed/);
});
test('formulários e validação mantêm sintaxe compatível',()=>{
  assert.doesNotThrow(()=>new Function(read('audit-app.js')));
  assert.doesNotThrow(()=>new Function(read('audit-validation.js')));
  assert.doesNotThrow(()=>new Function(read('audit-remote.js')));
});

test('campo numérico com badInput não apaga a última resposta persistida',()=>{
  const src=read('audit-app.js'),start=src.indexOf('  function captureForm() {'),
    end=src.indexOf('  function hydrateForm()',start);
  assert.ok(start>=0&&end>start);
  const pre=[
    "let audit={status:'IN_PROGRESS',auditId:'AUDIT-FICTICIA',data:{lighting:{total:'3',led:'2'}}};",
    "const localEditingBlockedId=null,stepIndex=0;",
    "const AUDIT_DATA={STATUS:{COMPLETED:'COMPLETED'},STEPS:[{id:'lighting'}]};",
    "const input={name:'led',validity:{badInput:true},closest(){return{querySelector(){return{textContent:'Lâmpadas LED'}}}}};",
    "const form={querySelectorAll(){return[input]}};",
    "const content={querySelector(){return form}},saveState={textContent:''};",
    "let isDirty=false;"
  ].join('\n');
  const fn=new Function(pre+src.slice(start,end)+
    'return {capture:captureForm,state:()=>({audit,isDirty,message:saveState.textContent})};');
  const f=fn();
  assert.equal(f.capture(),false);
  assert.equal(f.state().audit.data.lighting.led,'2');
  assert.equal(f.state().isDirty,true);
  assert.match(f.state().message,/Número inválido/);
});
test('potência estimada também exige memória do cálculo',()=>{
  const a=base();a.data.equipment={installedPower:'1200'};
  invalid(a,'memória do cálculo');
  a.data.equipment.calculationBasis='DADO FICTÍCIO PARA TESTE - soma de potências nominais';
  assert.equal(validate(a).valid,true);
});
test('fonte não reconhecida não pode validar uma medição',()=>{
  const a=base();a.data.conditions={lux:'250',source:'FONTE-FICTICIA-INCORRETA'};
  invalid(a,'escolha uma fonte válida');
});
test('status de rascunho sincronizado não significa auditoria concluída',()=>{
  const app=read('audit-app.js');
  assert.match(app,/Sem respostas de coleta/);
  assert.match(app,/Salvar ou sincronizar não conclui a auditoria/);
  assert.match(app,/Revisão das etapas:/);
});
