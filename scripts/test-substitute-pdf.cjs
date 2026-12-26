// Render the actual PDF generator with its actual Thai fonts; no live data or network.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript'),assert=require('node:assert/strict')
const root=process.cwd(),out=path.join(root,'tmp/pdfs/substitute-one-page'),modules=new Map(),documents=[]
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
async function buildPdf(input){const result=await load('lib/jspdf-substitute.ts').buildSubstitutePdf(input);return {...documents.at(-1),result}}
async function buildSchedulePdf(input){const result=await load('lib/jspdf-schedules.ts').buildSchedulePdfBlob(input);return {...documents.at(-1),...result}}
async function buildCoveragePdf(input){const result=await load('lib/jspdf-classroom-coverage.ts').buildClassroomCoveragePdf(input);return {...documents.at(-1),result}}
module.exports={buildPdf,buildSchedulePdf,buildCoveragePdf}

async function test(){
  const teacherNames={absent:'นายครูเจ้าของคาบ ทดสอบ',cover:'นางสาวครูสอนแทน ทดสอบ',second:'นายครูเจ้าของคาบ อีกท่าน'}
  const base={schoolName:'โรงเรียนทดสอบการจัดครูสอนแทน',logoUrl:'/brand/jarnsek-logo-sm.png',date:'2026-11-03',year:2569,term:'2',academicHead:'นางสาวครูวิชาการ ทดสอบ',director:'นายผู้อำนวยการ ทดสอบ',teachers:[],teacherNames,times:Array.from({length:8},(_,i)=>({period:i+1,is_break:false,start_time:`${8+i}:30`,end_time:`${9+i}:30`}))}
  const entries=n=>Array.from({length:n},(_,i)=>({absent_teacher_id:'absent',period:i+1,room_label:`ป.${i%6+1}/1`,subject_label:`รายวิชาทดสอบ ${i+1}`,substitute_teacher_id:'cover',leave_type:'ไปราชการ',note:null}))
  const save=async(name,result)=>fs.writeFileSync(path.join(out,name+'.pdf'),Buffer.from(await result.blob.arrayBuffer()))
  const bandSigners=['kindergarten','primary-lower','primary-upper','secondary-lower'].map((band,i)=>({
    band,name:'นางสาววิชาการ ทดสอบ'+(i+1),signatureUrl:i===1?base.logoUrl:null,
  }))
  for(const [name,rooms,expected] of [
    ['band',['ป.1/1','ป.3/2'],['ป.1-3']],
    ['mixed',['อ.2/1','ป.1/1','ป.5/1','ม.2/1','ม.5/1'],['อนุบาล','ป.1-3','ป.4-6','ม.1-3']],
    ['unassigned',['ม.6/2'],[]],
  ]){
    const {doc,events,result}=await buildPdf({...base,bandSigners,entries:entries(rooms.length).map((row,i)=>({...row,room_label:rooms[i]}))})
    assert.deepEqual(events.filter(e=>/^(วิชาการช่วงชั้น |หัวหน้าวิชาการ|ผู้อำนวยการสถานศึกษา)/.test(e.text)).map(e=>e.text),
      [...expected.map(label=>'วิชาการช่วงชั้น '+label),'หัวหน้าวิชาการ','ผู้อำนวยการสถานศึกษา'])
    assert.equal(doc.getNumberOfPages(),1)
    assert.ok(events.every(e=>e.y<=doc.internal.pageSize.getHeight()-8))
    await save(name,result)
  }
  {
    const split=await buildPdf({
      ...base,
      bandSigners,
      splitByBand:true,
      entries:[
        {absent_teacher_id:'absent',period:3,room_label:'ป.5/2',subject_label:'ภาษาอังกฤษ',substitute_teacher_id:'cover',leave_type:'ลาป่วย',note:null},
        {absent_teacher_id:'absent',period:4,room_label:'ป.6/1',subject_label:'ภาษาอังกฤษ',substitute_teacher_id:'cover',leave_type:'ลาป่วย',note:null},
        {absent_teacher_id:'second',period:4,room_label:'ม.3/1',subject_label:'ชุมนุม',substitute_teacher_id:'cover',leave_type:'ลาป่วย',note:null},
      ],
    })
    assert.equal(split.doc.getNumberOfPages(),2,'splitByBand puts ป.4-6 and ม.1-3 on separate pages')
    assert.deepEqual(split.events.filter(e=>e.page===1&&e.text.startsWith('วิชาการช่วงชั้น ')).map(e=>e.text),['วิชาการช่วงชั้น ป.4-6'])
    assert.deepEqual(split.events.filter(e=>e.page===2&&e.text.startsWith('วิชาการช่วงชั้น ')).map(e=>e.text),['วิชาการช่วงชั้น ม.1-3'])
    assert.ok(split.events.some(e=>e.page===1&&e.text.includes('ครูที่ลา 1 คน')))
    assert.ok(split.events.some(e=>e.page===2&&e.text.includes('ครูที่ลา 1 คน')))
    await save('split-by-band',split.result)
  }
  const coverage=await buildCoveragePdf({...base,bandSigners,document:{band:'primary-upper',date:base.date,absent:[{name:'ครูทดสอบ'}],rows:[{roomLabel:'ป.4/1',teacherName:'ครูดูแล'}]}})
  assert.deepEqual(coverage.events.filter(e=>e.text.startsWith('วิชาการช่วงชั้น')).map(e=>e.text),['วิชาการช่วงชั้น ป.4-6'])
  await save('coverage-band',coverage.result)
  const workload=await load('lib/jspdf-schedules.ts').buildWorkloadPdfBlob({...base,title:'สรุปภาระงานสอน ภาคเรียนที่ 2 ปีการศึกษา 2569',schoolLogoUrl:base.logoUrl,fileName:'workload.pdf',academicHeadName:base.academicHead,directorName:base.director,
    rows:Array.from({length:45},(_,i)=>({name:'นางสาวทดสอบ บุคลากร '+(i+1),hours:25,note:'กิจกรรมครู 120 นาที/สัปดาห์ (แยกจากคาบสอน)'}))})
  const table=documents.at(-1).doc.lastAutoTable
  assert.equal(table.body.length,45)
  assert.ok(table.body.every(r=>r.height>9 && r.cells[3].text.length>1))
  await save('workload',workload)
  const staff=await load('lib/jspdf-staff.ts').buildStaffPdf(base.schoolName,Array.from({length:45},(_,i)=>({
    prefix:'นาย',full_name:'ทดสอบ รายชื่อ'+(i+1),position:i?'ครู':'ผู้อำนวยการโรงเรียน',username:i?'teacher'+i:'test-account-with-an-extra-long-username',email:'private@example.test',password:'secret',
  })))
  const personnel=documents.at(-1)
  assert.equal(personnel.doc.lastAutoTable.body.length,45)
  assert.equal(personnel.events.filter(e=>e.text==='รายชื่อบุคลากร').length,personnel.doc.getNumberOfPages())
  assert.ok(!personnel.events.some(e=>/private|secret/.test(e.text)))
  await save('staff',staff)
  console.log('PASS: band signatures, mixed levels, coverage, workload wrapping, staff pagination')
  const cases=[
    ['six-with-logo',{...base,entries:entries(6)},1],
    ['footer-long',{...base,note:'คำชี้แจงเพิ่มเติม '.repeat(90)+'จบหมายเหตุท้ายเอกสาร',entries:entries(6)},null],
    ['footer-note',{...base,note:'คาบคอมสอนปกติ\nคาบว่ายน้ำสอนปกติ',entries:entries(6)},1],
    ['eight-with-logo',{...base,entries:entries(8)},1],
    ['six-without-logo',{...base,logoUrl:null,entries:entries(6)},1],
    ['two-teachers',{...base,entries:[...entries(6),...entries(6).map(row=>({...row,absent_teacher_id:'second'}))]},1],
    ['eight-substitutes',{...base,teacherNames:{...teacherNames,...Object.fromEntries(entries(8).map((_,i)=>['cover'+i,'นางสาวครูสอนแทน นามสกุลยาวพิเศษ '+i]))},workload:Object.fromEntries(entries(8).map((_,i)=>['cover'+i,{scheduled:2,substitutes:1,termAssignments:21}])),entries:entries(8).map((row,i)=>({...row,substitute_teacher_id:'cover'+i}))},1],
    ['many-periods',{...base,entries:entries(23)},null],
    ['long-notes',{...base,entries:entries(6).map((row,i)=>({...row,note:i===0?'รายละเอียดการสอนเพิ่มเติม '.repeat(240)+'END LONG NOTE 123':null}))},null],
    ['wrapped-names',{...base,schoolName:'โรงเรียนสาธิตทดสอบการจัดการเรียนการสอนและการบันทึกข้อมูล '+ 'ทดสอบชื่อโรงเรียน '.repeat(8),academicHead:'นางสาวหัวหน้าวิชาการ '+ 'ทดสอบนามสกุลยาว '.repeat(7),director:'นายผู้อำนวยการ '+ 'ทดสอบนามสกุลยาว '.repeat(7),entries:entries(6)},null],
  ]
  for(const [name,input,expected] of cases){
    const {doc,events,result}=await buildPdf(input),pages=doc.getNumberOfPages()
    if(expected)assert.equal(pages,expected,`${name}: table and signatures fit together`)
    else if(name==='many-periods'||name==='long-notes')assert.ok(pages>1,`${name}: genuinely long content continues without shrinking text`)
    if(name==='footer-long')assert.ok(events.some(e=>e.text.includes('จบหมายเหตุท้ายเอกสาร')));
    if(name==='footer-note'){assert.ok(events.some(e=>e.text.includes('คาบคอมสอนปกติ')));assert.ok(events.some(e=>e.text.includes('คาบว่ายน้ำสอนปกติ')))}
    const owner=events.filter(event=>event.text.startsWith('ลงชื่อครูเจ้าของคาบ'))
    assert.equal(owner.length,0,'No absent teacher signature'); assert.equal(events.filter(event=>event.text==='หัวหน้าวิชาการ').length,1,'One closing signature block for the complete document')
    assert.equal(events.filter(event=>/^รายวิชาทดสอบ \d+$/.test(event.text)).length,input.entries.length,'Every row survives pagination')
    assert.equal(events.some(event=>/สรุปภาระงาน|เทอมนี้|รวมวันนี้|สอนแทน 1 ครั้ง =/.test(event.text)),false,'Workload summary and explanation are not printed')
    for(const signature of events.filter(event=>event.text==='หัวหน้าวิชาการ')){
      assert.ok(events.some(event=>event.page===signature.page&&(/รายวิชาทดสอบ/.test(event.text)||/รายละเอียดการสอนเพิ่มเติม|END LONG NOTE|หมายเหตุ|คำชี้แจง/.test(event.text))),'No orphan signature-only page')
      assert.ok(events.some(event=>event.page===signature.page&&event.text==='หัวหน้าวิชาการ'))
      assert.ok(events.some(event=>event.page===signature.page&&event.text==='ผู้อำนวยการสถานศึกษา'))
    }
    for(const event of events){
      assert.ok(event.y<=doc.internal.pageSize.getHeight()-8+0.01,'No text below the page footer')
      if(!/^(หน้า |สอนแทน 1 ครั้ง =)/.test(event.text))assert.ok(event.y<=doc.internal.pageSize.getHeight()-15+0.01,'Body and signatures stay within margins')
    }
    if(name==='long-notes')assert.ok(events.some(event=>event.text.includes('END LONG NOTE 123')),'The complete long note is retained')
    fs.writeFileSync(path.join(out,name+'.pdf'),Buffer.from(await result.blob.arrayBuffer()))
    console.log(`PASS: ${name} (${pages} pages)`)
  }
}
if(require.main===module)test().catch(error=>{console.error(error);process.exitCode=1})
