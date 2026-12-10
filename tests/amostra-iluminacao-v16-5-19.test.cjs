'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const modulePlan=()=>new Function('globalThis',read('sampling-plan.js')+'\nreturn CJV_SAMPLE_PLAN;')({});
const env=(id,block,name,type='salas',extra={})=>({environmentId:id,blockId:block,blockName:block,name,type,auditEnabled:true,...extra});
test('não escolhe automaticamente representantes de salas repetitivas',()=>{
  const p=modulePlan().build([env('A1','A','Sala de Aula'),env('A2','A','Sala de Aula'),env('ADM','A','Secretaria','administrativo')]);
  assert.equal(p.fixed.length,1);assert.equal(p.representativeGroups.length,1);assert.equal(p.representativeGroups[0].selected,null);assert.equal(p.unresolvedGroups,1);assert.equal(p.validated,false);
});
test('ambientes não repetitivos entram no plano e identificação pendente fica fora',()=>{
  const p=modulePlan().build([env('X','A','Laboratório','laboratorio'),env('Y','A','Sala não identificada','administrativo',{pendingIdentification:true})]);
  assert.deepEqual(p.fixed.map(x=>x.environmentId),['X']);assert.equal(p.pendingIdentification.length,1);assert.equal(p.selected.length,1);
});
test('plano em rascunho não libera cobertura percentual',()=>{
  const plan=modulePlan();const global={CJV_SAMPLE_PLAN:plan};
  const AUDIT_DATA={environments:[env('X','A','Laboratório','laboratorio'),env('A1','A','Sala de Aula'),env('A2','A','Sala de Aula')]};
  const m=new Function('document','window','globalThis','AUDIT_DATA',read('campus-insights.js')+'\nreturn CAMPUS_INSIGHTS;')({getElementById:()=>null},{addEventListener(){}},global,AUDIT_DATA);
  const p=m.sampleProgress({rows:[{environmentId:'X'}]});assert.equal(p.completedSelected,1);assert.equal(p.coverage,null);
});
test('controle aparece na interface e módulo carrega antes dos indicadores',()=>{
  const html=read('index.html');assert.match(html,/id="lightingSampleControl"/);assert.match(html,/id="lightingSampleSummary"/);assert.ok(html.indexOf('sampling-plan.js')<html.indexOf('campus-insights.js'));assert.match(read('sw.js'),/\.\/sampling-plan\.js/);
});
test('audit-data preserva identificação pendente',()=>{assert.match(read('audit-data.js'),/pendingIdentification: Boolean\(item\.pendingIdentification \|\| block\.pendingIdentification\)/);});
