const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const m=new Function('document','window','globalThis',read('campus-insights.js')+'\nreturn CAMPUS_INSIGHTS;')({getElementById:()=>null},{addEventListener(){}},{});
const envs=[{environmentId:'A1',blockId:'A',blockName:'Bloco A',name:'Sala fictícia 1',roomNumber:1},{environmentId:'A2',blockId:'A',blockName:'Bloco A',name:'Sala fictícia 2',roomNumber:2},{environmentId:'B1',blockId:'B',blockName:'Bloco B',name:'Sala fictícia 3',roomNumber:3}];
const rec=(id,total,led,extra={})=>({auditId:'FICTICIO-'+id,environmentId:id,status:'COMPLETED',syncState:'SYNCED',completedAt:'2026-12-07T10:00:00Z',data:{lighting:{total,led}},...extra});
test('ponderação por bloco e conjunto, sem média simples',()=>{
  const r=m.completedLighting([rec('A1',10,6),rec('A2',2,2),rec('B1',8,0)],envs);
  assert.equal(r.countedRooms,3);assert.equal(r.lamps,20);assert.equal(r.ledShare,40);assert.equal(r.byBlock[0].ledShare,67);assert.equal(r.rows.length,3);
});
test('rascunho mais novo não substitui conclusão',()=>{
  const r=m.completedLighting([rec('A1',10,6),rec('A1',20,20,{status:'IN_PROGRESS',completedAt:'2026-12-08T10:00:00Z'})],envs);
  assert.equal(r.lamps,10);assert.equal(r.ledShare,60);
});
test('última conclusão inválida não faz retornar silenciosamente à anterior',()=>{
  const r=m.completedLighting([rec('A1',10,6),rec('A1',4,5,{completedAt:'2026-12-08T10:00:00Z'})],envs);
  assert.equal(r.countedRooms,0);assert.equal(r.invalid,1);
});
test('conflitos, registros públicos e ambiente desconhecido não entram',()=>{
  const r=m.completedLighting([rec('A1',10,6,{syncState:'CONFLICT'}),rec('A2',3,3,{publicOnly:true}),rec('X',1,1)],envs);
  assert.equal(r.countedRooms,0);assert.equal(r.outsideRegistry,1);
});
test('zero conferido e numerador ausente não viram percentuais falsos',()=>{
  const r=m.completedLighting([rec('A1',0,0),rec('A2',4,'',{syncState:'LOCAL_ONLY'}),rec('B1',10,6)],envs);
  assert.equal(r.ledShare,60);assert.equal(r.pendingRooms,1);assert.equal(r.ledRooms,2);assert.equal(r.workingShare,null);
});
test('quantidades explícitas inválidas e somas incompatíveis são rejeitadas',()=>{
  for(const lighting of [{total:10,led:'abc'},{total:10,led:6,fluorescent:2,other:0},{total:10,working:6,defective:2}]){
    assert.equal(m.completedLighting([rec('A1',0,0,{data:{lighting}})],envs).invalid,1);
  }
});
test('leitura remota exige autorização, conclusão e sincronização',()=>{
  const s=read('audit-remote.js');assert.match(s,/\.eq\('status', 'COMPLETED'\)\.eq\('sync_complete', true\)/);
  assert.match(s,/lighting:private_payload->data->lighting/);
  assert.match(s,/if \(!access\.admin\) query = query\.eq\('owner_id', user\.id\)/);
});
