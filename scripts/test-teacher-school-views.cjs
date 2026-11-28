const fs=require('fs'),path=require('path'),vm=require('vm'),ts=require('typescript'),assert=require('node:assert/strict'),cache={}
let session={userId:'teacher1',schoolId:'schoolA',role:'teacher'},fail=false,loads=0
const rows={academic_years:[{id:'yearA',school_id:'schoolA',year_be:2569,is_active:true},{id:'yearB',school_id:'schoolB',year_be:2569}],classrooms:[{id:'own',level:'ป.1',room:1,school_id:'schoolA',academic_year_id:'yearA'},{id:'other',level:'ม.1',room:2,school_id:'schoolA',academic_year_id:'yearA'},{id:'foreign',level:'ม.6',room:1,school_id:'schoolB',academic_year_id:'yearB'}],users:[{id:'teacher1',role:'teacher',school_id:'schoolA'},{id:'teacher2',role:'teacher',school_id:'schoolA'},{id:'foreignTeacher',role:'teacher',school_id:'schoolB'}],schools:[{id:'schoolA',name:'โรงเรียน A'}],students:[{classroom_id:'other',student_number:1,student_code:'1001',prefix:'เด็กชาย',first_name:'นักเรียน',last_name:'ต่างห้อง'}]}
const db={from(table){const filters=[];let columns='*';const result=()=>({data:fail?null:(rows[table]||[]).filter(r=>filters.every(fn=>fn(r))).map(r=>columns==='*'?r:Object.fromEntries(columns.split(',').map(k=>[k.trim(),r[k.trim()]]))),error:fail?{message:'offline'}:null});const q={select(c){columns=c;return q},eq(k,v){filters.push(r=>r[k]===v);return q},in(k,values){filters.push(r=>values.includes(r[k]));return q},or(){return q},order(){return q},maybeSingle:async()=>{const r=result();return {...r,data:r.data?.[0]||null}},then(a,b){return Promise.resolve(result()).then(a,b)}};return q}}
function load(file){const abs=path.resolve(file);if(cache[abs])return cache[abs];const exports={};cache[abs]=exports;vm.runInNewContext(ts.transpileModule(fs.readFileSync(abs,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,console,Date,require(name){
 if(name==='server-only')return {};if(name==='@/lib/session')return {getSession:async()=>session};if(name==='@/lib/supabase')return {createServerClient:()=>db}
 if(name==='@/lib/schedule-store')return {loadSchedule:async(school,year)=>{loads++;if(school!=='schoolA'||year!=='yearA')throw Error('ไม่พบปีการศึกษาในโรงเรียนนี้');return {teacherNames:{teacher1:'ครูหนึ่ง',teacher2:'ครูสอง'}}}}
 if(name==='@/lib/schedule-teaching-view')return {scheduleTeachingView:(data,id)=>({'1-1':{label:'คณิต',room_line:'ป.1/1',subject_line:'ค1 คณิต'}})}
 if(name==='@/lib/teacher-homeroom')return {readHomeroomSeats:async()=>[],withHomeroomOrder:async(_db,_school,teachers)=>teachers}
 if(['@/lib/schedule-preparation','@/app/(shell)/settings/actions','@/lib/schedule-operations'].includes(name))return {}
 if(name.startsWith('@/'))return load(name.slice(2)+'.ts');if(name.startsWith('.'))return load(path.join(path.dirname(abs),name+'.ts'));return require(name)
 }});return exports}
async function test(){
 const names=load('app/(shell)/export/name-list/actions.ts'),schedules=load('app/(shell)/schedules/actions.ts')
 for(const role of ['teacher','academic_head']){
  session.role=role
  const init=await names.fetchNameListExportInit();assert.equal(init.classrooms.length,2);assert.ok(init.classrooms.some(r=>r.id==='other'));assert.ok(!init.classrooms.some(r=>r.id==='foreign'))
  const data=await names.fetchNameListStudents('other');assert.equal(data.students[0].last_name,'ต่างห้อง')
  await assert.rejects(names.fetchNameListStudents('foreign'),/ห้องเรียน/)
  for(const teacher of ['teacher1','teacher2'])assert.ok((await schedules.fetchTeachingScheduleGrid(teacher,'yearA',2))['1-1'])
  assert.equal(Object.keys(await schedules.fetchSchedulePdfGrids('yearA',2,'teaching',['teacher1','teacher2'])).length,2)
  const before=loads;await assert.rejects(schedules.fetchTeachingScheduleGrid('foreignTeacher','yearA',2),/ครูในโรงเรียน/);assert.equal(loads,before)
  await assert.rejects(schedules.fetchSchedulePdfGrids('yearA',2,'teaching',['teacher1','foreignTeacher']),/ครูในโรงเรียน/)
  await assert.rejects(schedules.fetchTeachingScheduleGrid('teacher2','yearB',2),/ปีการศึกษา/)
 }
 fail=true;await assert.rejects(names.fetchNameListExportInit(),/โหลด/);await assert.rejects(schedules.fetchTeachingScheduleGrid('teacher2','yearA'),/ตรวจข้อมูล/);fail=false
 session={...session,role:'teacher'};assert.equal((await schedules.fetchScheduleInit()).canEdit,false,'Read access must not grant timetable edit access')
 session={...session,mustChangePassword:true};await assert.rejects(names.fetchNameListExportInit(),/สิทธิ์/)
 session=null;await assert.rejects(names.fetchNameListExportInit(),/สิทธิ์/);await assert.rejects(schedules.fetchTeachingScheduleGrid('teacher2','yearA'),/สิทธิ์/)
 console.log('PASS teacher school views: all own-school classrooms, other-class roster, peer timetable and batch PDF, foreign-school/year rejection, error handling, no edit grant, authentication')
}
test().catch(e=>{console.error(e);process.exitCode=1})
