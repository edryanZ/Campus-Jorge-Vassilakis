const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const m=new Function('document','window','globalThis',read('campus-insights.js')+'\nreturn CAMPUS_INSIGHTS;')({getElementById:()=>null},{addEventListener(){}},{});
const env=[{environmentId:'A1',blockId:'A',blockName:'Bloco A',name:'Sala 1'},{environmentId:'A2',blockId:'A',blockName:'Bloco A',name:'=SUM(1;2)'}];
const rec=(id,lighting)=>({auditId:'FICTICIO-'+id,environmentId:id,status:'COMPLETED',completedAt:'2026-12-08T12:00:00Z',syncState:'SYNCED',ownerId:'CONTA-PRIVADA',data:{identification:{inspector:'NOME-PRIVADO'},lighting:{...lighting,notes:'NOTA-PRIVADA'}},evidenceIds:['FOTO-PRIVADA']});
const result=m.completedLighting([rec('A1',{total:10,led:6,working:9,defective:1,fluorescent:4,other:0}),rec('A2',{total:2,led:0})],env);
test('agregação distingue bases de LED e funcionamento',()=>{
  assert.equal(result.ledDenominator,12);assert.equal(result.functioningDenominator,10);
  assert.equal(result.ledShare,50);assert.equal(result.workingShare,90);assert.equal(result.defectiveRooms,1);
});
test('CSV por ambiente tem cabeçalho, BOM e fonte; sem informações privadas',()=>{
  const csv=m.lightingCsv(result,'Servidor · teste',true,'rooms');
  assert.equal(csv.charCodeAt(0),0xFEFF);assert.match(csv,/ID ambiente/);assert.match(csv,/Servidor · teste/);
  assert.match(csv,/"SIM"/);assert.doesNotMatch(csv,/CONTA-PRIVADA|NOME-PRIVADO|NOTA-PRIVADA|FOTO-PRIVADA/);
  assert.match(csv,/"A1";"Bloco A";"Sala 1"/);
});
test('exportação preserva zero e deixa desconhecido em branco',()=>{
  const csv=m.lightingCsv(result,'Local',false,'rooms');
  assert.match(csv,/"2";"0";"";"";"";"";"0";""/);
});
test('fórmula em texto é neutralizada e aspas escapadas',()=>{
  const x={...result,rows:[{...result.rows[0],name:'  =HYPERLINK("x")'}]};
  assert.match(m.lightingCsv(x,'Local',false,'rooms'),/"'  =HYPERLINK\(""x""\)"/);
});
test('CSV de blocos e conjunto oferece denominadores reproduzíveis',()=>{
  const csv=m.lightingCsv(result,'Local',false,'summary');
  assert.match(csv,/Denominador LED/);assert.match(csv,/Denominador funcionamento/);
  assert.match(csv,/"Conjunto";"";"2";"12";"6";"2";"12";"50"/);
  assert.match(csv,/"Bloco";"Bloco A";"2";"12"/);
});
test('campos e botões existem, e exportação reconfirma acesso e sessão',()=>{
  assert.match(read('index.html'),/id="lightingResultsChart"/);
  assert.match(read('index.html'),/id="lightingExportRooms"[^>]*disabled/);
  assert.match(read('index.html'),/id="lightingExportSummary"[^>]*disabled/);
  assert.match(read('campus-insights.js'),/snapshot !== resultSnapshot/);
  assert.match(read('campus-insights.js'),/confirmedUser\?\.id !== permission\.userId/);
  assert.match(read('campus-insights.js'),/permission\.admin && !access\.admin/);
});
