// Render the actual PDF generator with its actual Thai fonts; no live data or network.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript'),assert=require('node:assert/strict')
const root=process.cwd(),out=path.join(root,'tmp/pdfs/name-list'),modules=new Map(),documents=[]
fs.mkdirSync(out,{recursive:true})
const originalJsPDF=require('jspdf').jsPDF
class RecordedPdf extends originalJsPDF {
  constructor(...args){super(...args);const events=[],originalText=this.text;this.text=(...args)=>{const lines=Array.isArray(args[0])?args[0].length:1;events.push({text:[args[0]].flat().join(' '),x:args[1],y:args[2]+(lines-1)*this.getFontSize()*this.getLineHeightFactor()/this.internal.scaleFactor,size:this.getFontSize(),page:this.getCurrentPageInfo().pageNumber});return originalText.apply(this,args)};documents.push({doc:this,events})}
}
function load(file){
  if(modules.has(file))return modules.get(file)
  const exports={};modules.set(file,exports)
  const source=ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText
  vm.runInNewContext(source,{exports,console,Buffer,Blob,Intl,Date,Map,Set,Uint8Array,fetch:async url=>{
    if(String(url).startsWith('data:'))return fetch(url)
    assert.ok(String(url).startsWith('/fonts/')||String(url).startsWith('/brand/'),'No network in PDF tests')
    const file=path.join(root,'public',url);return new Response(fs.readFileSync(file),{headers:{'Content-Type':url.endsWith('.png')?'image/png':'font/ttf'}})
  },require:name=>name==='jspdf'?{jsPDF:RecordedPdf}:name.startsWith('@/')?load(name.slice(2)+'.ts'):name.startsWith('.')?load(path.join(path.dirname(file),name+'.ts')):require(name)},{filename:file})
  return exports
}

const build=load('lib/jspdf-name-list.ts').buildStudentNameListPdfBlob;
(async()=>{
 const students=Array.from({length:50},(_,i)=>({student_number:i+1,student_code:String(10001+i),prefix:i%2?'เด็กหญิง':'เด็กชาย',first_name:'นักเรียนทดสอบ'+(i+1),last_name:'สกุลตัวอย่าง'}));
 const base={schoolName:'โรงเรียนทดสอบเอกสารรายชื่อนักเรียน',yearBe:2569,classroomLabel:'ม.1/1',students};
 for(const [name,options] of [['names',{}],['scores-30',{withScoreTable:true,students:students.slice(0,30)}],['scores-50',{withScoreTable:true}],['landscape-25',{withScoreTable:true,scoreColumns:25,orientation:'landscape'}],['long-names',{withScoreTable:true,schoolName:'โรงเรียนสาธิตทดสอบการจัดการเรียนการสอนและส่งออกเอกสารรายชื่อนักเรียน',students:Array.from({length:80},(_,i)=>({...students[i%50],student_number:i+1,first_name:'ทดสอบชื่อที่ยาวเป็นพิเศษ',last_name:'ทดสอบนามสกุลที่ยาวเป็นพิเศษ'}))}]]){
  const input={...base,...options},result=await build(input),{doc,events}=documents.at(-1);const table=doc.lastAutoTable;
  assert.equal(table.body.length,input.students.length,'All students survive pagination');assert.equal(table.columns.length,input.withScoreTable?3+(input.scoreColumns||10):3);
  assert.ok(events.some(e=>e.text.includes('นักเรียนทดสอบ1 สกุลตัวอย่าง')||e.text.includes('ทดสอบชื่อที่ยาว')),'Given name and surname separated');
  assert.ok(!events.some(e=>e.text.includes('jsPDF')||e.text.includes('บนเครื่องผู้ใช้')));
  for(const e of events)assert.ok(e.y<=doc.internal.pageSize.getHeight()-7,'Text stays inside page');
  if(input.students.length<=50&&input.orientation!=='landscape')assert.equal(doc.getNumberOfPages(),1,'A class up to 50 fits portrait A4');
  if(input.withScoreTable){
   const previous=(doc.internal.pageSize.getWidth()-24-12-24-(input.orientation==='landscape'?88:70))/(input.scoreColumns||10)
   assert.ok(Math.abs(table.columns[3].width-previous*1.3)<.001,'Writing columns exactly 30% wider')
   assert.ok(Math.abs(table.columns.reduce((sum,col)=>sum+col.width,0)-(doc.internal.pageSize.getWidth()-20))<.001,'Table fits printable width')
  }
  assert.ok(!events.some(e=>e.text.includes('รายวิชา')),'No subject line or placeholder');
  assert.ok(events.filter(e=>e.text.includes('นักเรียนทดสอบ')||e.text.includes('ทดสอบชื่อที่ยาว')).every(e=>e.size>=8&&e.size<=12),'Student names fit available space');
  fs.writeFileSync(path.join(out,name+'.pdf'),Buffer.from(await result.blob.arrayBuffer()));console.log('PASS '+name+': '+doc.getNumberOfPages()+' pages');
 }
 await assert.rejects(build({...base,students:[]}),/ไม่มีรายชื่อ/);await assert.rejects(build({...base,withScoreTable:true,scoreColumns:99}),/จำนวนช่อง/);
})().catch(e=>{console.error(e);process.exitCode=1});
