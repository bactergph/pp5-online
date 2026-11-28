const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript'),assert=require('node:assert/strict'),cache={}
function load(file){const abs=path.resolve(file);if(cache[abs])return cache[abs];const exports={};cache[abs]=exports;vm.runInNewContext(ts.transpileModule(fs.readFileSync(abs,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,console,Date,performance,structuredClone,AbortController,crypto:require('node:crypto').webcrypto,require(name){if(name==='./schedule-device-run')return {solveScheduleOnDevice:async(...args)=>load('lib/schedule-device-build.ts').buildDeviceDraft(...args)};if(name.startsWith('.'))return load(path.resolve(path.dirname(abs),name+'.ts'));if(name.startsWith('@/'))return load(name.slice(2)+'.ts');return {}}});return exports}
async function test(){
 const model=load('lib/classroom-coverage.ts'),free=load('lib/schedule-device-free.ts'),view=load('lib/schedule-device-view.ts'),storage=load('lib/schedule-device-document-storage.ts')
 const teachers=[{id:'a',name:'ครูไม่อยู่'},{id:'b',name:'ครูดูแล'},{id:'c',name:'ครูอีกคน'}],rooms=[{id:'r1',label:'ป.1/1'},{id:'r2',label:'ป.2/1'},{id:'r3',label:'ป.4/1'}]
 const plan={...free.normalizePlan({teachers,rooms,substitutes:{}}),substitutes:{}}
 let bundle={year:'2569',semester:2,terms:{1:structuredClone(plan),2:structuredClone(plan)}},failWrite=false
 const api=load('lib/schedule-device-services.ts').createDeviceScheduleServices({read:()=>bundle,write:async next=>{if(failWrite)return false;bundle=next;return true}})
 const draft={date:'2026-11-27',band:'primary-lower',absentIds:['a'],note:'คาบคอมสอนปกติ คาบว่ายน้ำสอนปกติ',rows:[{roomId:'r1',teacherId:'b'},{roomId:'r2',teacherId:'b'}]}
 assert.equal(model.coverageBand('อ.1/2'),'kindergarten');assert.equal(model.coverageBand('ม.6/1'),'secondary-upper')
 assert.throws(()=>model.prepareCoverage({...draft,rows:[{roomId:'r3',teacherId:'b'}]},teachers,rooms),/ช่วงชั้น/)
 assert.throws(()=>model.prepareCoverage({...draft,rows:[{roomId:'r1',teacherId:'a'}]},teachers,rooms),/ครู/)
 assert.throws(()=>model.prepareCoverage({...draft,date:'2026-02-30'},teachers,rooms),/วันที่/)
 assert.throws(()=>model.prepareCoverage({...draft,rows:[...draft.rows,draft.rows[0]]},teachers,rooms),/ซ้ำ/)
 assert.throws(()=>model.prepareCoverage({...draft,rows:[draft.rows[0]]},teachers,rooms),/ครบทุกห้อง/)
 assert.equal(model.coverageWarnings('b','r1',draft.rows,[{teacherId:'b',period:1,kind:'activity',label:'PLC',start_time:'15:30',end_time:'16:30'}]).length,2)
 const before=view.deviceScheduleKey(plan),sibling=JSON.stringify(bundle.terms[1])
 const created=await api.saveClassroomCoverage('2569',2,draft,null,0);assert.ok(!created.error,created.error);const saved=created.data
 assert.equal((await api.fetchClassroomCoverage('2569',2)).length,1)
 assert.equal(view.deviceScheduleKey(bundle.terms[2]),before,'Coverage must not invalidate normal schedule draft')
 assert.equal(JSON.stringify(bundle.terms[1]),sibling)
 assert.equal(JSON.stringify(free.toDeviceSnapshot(bundle.terms[2],[])).includes('classroomCoverage'),false)
 assert.match((await api.saveClassroomCoverage('2569',2,draft,null,0)).error,/มีเอกสาร/)
 assert.match((await api.saveClassroomCoverage('2569',2,draft,saved.id,0)).error,/แก้ไข/)
 failWrite=true;assert.match((await api.saveClassroomCoverage('2569',2,draft,saved.id,1)).error,/ไม่สำเร็จ/);failWrite=false
 const update=await api.saveClassroomCoverage('2569',2,{...draft,rows:[{roomId:'r1',teacherId:'c'},{roomId:'r2',teacherId:'b'}]},saved.id,1);assert.ok(!update.error,update.error);const edited=update.data
 assert.equal(edited.revision,2);assert.equal(edited.note,draft.note)
 const split=storage.splitDeviceDocuments(bundle),joined=storage.joinDeviceDocuments(split.schedule,split.documents)
 assert.equal(JSON.stringify(split.schedule).includes('classroomCoverage'),false)
 assert.equal(joined.terms[2].classroomCoverage[0].rows[0].teacherName,'ครูอีกคน')
 model.validateCoverageDocuments(joined.terms[2].classroomCoverage)
 assert.throws(()=>model.validateCoverageDocuments([{...edited,rows:[{roomId:'r1',teacherId:'b'}]}]),/ไม่ถูกต้อง/)
 assert.match((await api.deleteClassroomCoverage('2569',2,saved.id,1)).error,/แก้ไข/)
 await api.deleteClassroomCoverage('2569',2,saved.id,2);assert.equal((await api.fetchClassroomCoverage('2569',2)).length,0)
 console.log('PASS coverage: bands, dates, absent teachers, duplicate rooms, conflicts, CRUD, stale writes, failed writes, isolation and backup')
 const {buildCoveragePdf}=require('./test-substitute-pdf.cjs')
 const base={document:edited,schoolName:'โรงเรียนทดสอบการดูแลประจำชั้น',year:2569,term:'2',academicHead:'นางสาวหัวหน้าวิชาการ ทดสอบ',director:'นายผู้อำนวยการ ทดสอบ'}
 for(const count of [9,30]){
  const document={...edited,rows:Array.from({length:count},(_,i)=>({roomId:'r'+i,roomLabel:`ป.${Math.floor(i/5)+1}/${i%5+1}`,teacherId:'b',teacherName:'นางสาวครูดูแลประจำชั้น นามสกุลทดสอบ'}))}
  const {doc,events,result}=await buildCoveragePdf({...base,document})
  assert.equal(doc.internal.pageSize.getWidth()<doc.internal.pageSize.getHeight(),true)
  assert.equal(events.filter(e=>e.text==='นางสาวครูดูแลประจำชั้น นามสกุลทดสอบ').length,count)
  assert.equal(events.filter(e=>e.text==='หัวหน้าวิชาการ').length,1);assert.ok(events.some(e=>e.text.includes('คาบคอมสอนปกติ')))
  assert.ok(events.every(e=>e.y<=289),'No text outside the page')
  if(count===9)assert.equal(doc.getNumberOfPages(),1);else assert.ok(doc.getNumberOfPages()>1)
  fs.mkdirSync('tmp/pdfs/coverage',{recursive:true});fs.writeFileSync(`tmp/pdfs/coverage/${count}-rooms.pdf`,Buffer.from(await result.blob.arrayBuffer()))
 }
 console.log('PASS coverage PDF: portrait, nine rooms fit one page, 30 rooms paginate, all names and signatures retained')
}
test().catch(error=>{console.error(error);process.exitCode=1})
