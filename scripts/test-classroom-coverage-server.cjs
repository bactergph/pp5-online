// Real SQL schema + real server service; only Supabase transport/session are adapted.
const {PGlite}=require('@electric-sql/pglite'),fs=require('fs'),path=require('path'),vm=require('vm'),ts=require('typescript'),assert=require('node:assert/strict')
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const session={schoolId:id(1),userId:id(31),role:'admin'},db=new PGlite(),writes=[]
function from(table){
 const filters=[],orders=[],state={kind:'read',values:null,offset:0,limit:500}
 const q={select(){return q},eq(k,v){filters.push([k,v]);return q},order(k,o={}){orders.push(`"${k}" ${o.ascending===false?'desc':'asc'}`);return q},range(a,b){state.offset=a;state.limit=b-a+1;return q},insert(v){state.kind='insert';state.values=v;return q},update(v){state.kind='update';state.values=v;return q},delete(){state.kind='delete';return q},async maybeSingle(){const r=await run();return {...r,data:r.data?.[0]||null}},async single(){return q.maybeSingle()},then(resolve,reject){return run().then(resolve,reject)}}
 async function run(){
  const params=[],bind=value=>{params.push(value&&typeof value==='object'?JSON.stringify(value):value);return '$'+params.length}
  let sql
  if(state.kind==='insert'){const entries=Object.entries(state.values);sql=`insert into "${table}" (${entries.map(([key])=>`"${key}"`).join(',')}) values (${entries.map(([,v])=>bind(v)).join(',')}) returning *`}
  else{
   sql=state.kind==='update'?`update "${table}" set ${Object.entries(state.values).map(([k,v])=>`"${k}"=${bind(v)}`).join(',')}`:state.kind==='delete'?`delete from "${table}"`:`select * from "${table}"`
   if(filters.length)sql+=' where '+filters.map(([k,v])=>`"${k}"=${bind(v)}`).join(' and ')
   if(state.kind==='read')sql+=(orders.length?' order by '+orders.join(','):'')+` limit ${state.limit} offset ${state.offset}`;else sql+=' returning *'
  }
  if(state.kind!=='read')writes.push(table)
  try{return {data:(await db.query(sql,params)).rows,error:null}}catch(e){return {data:null,error:{message:e.message,code:e.code}}}
 }
 return q
}
const cache={}
function load(file){const abs=path.resolve(file);if(cache[abs])return cache[abs];const exports={};cache[abs]=exports;vm.runInNewContext(ts.transpileModule(fs.readFileSync(abs,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{exports,Date,console,require(name){if(name==='server-only')return {};if(name==='./session')return {getSession:async()=>session};if(name==='./supabase')return {createServerClient:()=>({from})};if(name.startsWith('.'))return load(path.resolve(path.dirname(abs),name+'.ts'));return require(name)}});return exports}
async function test(){try{
 await db.exec(`create role anon;create role authenticated;create role service_role;
 create table schools(id uuid primary key);create table academic_years(id uuid primary key,school_id uuid);
 create table users(id uuid primary key,school_id uuid,prefix text,full_name text);
 create table subjects(id uuid primary key,school_id uuid);
 create table class_subjects(id uuid primary key,subject_id uuid,teacher_id uuid);
 create table classrooms(id uuid primary key,school_id uuid,academic_year_id uuid,level text,room text,schedule_enabled boolean);
 create table class_schedule_slots(id uuid primary key,note text);insert into class_schedule_slots values('${id(90)}','unchanged');
 insert into schools values('${id(1)}'),('${id(2)}');
 insert into academic_years values('${id(10)}','${id(1)}'),('${id(11)}','${id(2)}');
 insert into users values('${id(30)}','${id(1)}','นาย','ครูลา'),('${id(31)}','${id(1)}','นางสาว','ครูดูแล'),('${id(32)}','${id(2)}','','ครูต่างโรงเรียน');
 insert into classrooms values('${id(20)}','${id(1)}','${id(10)}','ป.1','1',true),('${id(21)}','${id(2)}','${id(11)}','ป.1','1',true);`)
 await db.exec('create function backup_set_restore_triggers(boolean) returns void language plpgsql as $$ begin return; end $$;')
 const backupSql=fs.readFileSync('supabase/migrations/110_school_backup_batches.sql','utf8')
 for(const name of ['backup_restore_clear_batch','backup_restore_insert_batch']){
  const definition=backupSql.slice(backupSql.indexOf(`create or replace function public.${name}(`)).split('\n$$;')[0]+'\n$$;'
  await db.exec(definition)
 }
 await db.exec(fs.readFileSync('supabase/migrations/111_backup_skip_generated_columns.sql','utf8'))
 await db.exec(fs.readFileSync('supabase/migrations/117_classroom_coverage_documents.sql','utf8'))
 const api=load('lib/classroom-coverage-server.ts'),draft={date:'2026-11-27',band:'primary-lower',absentIds:[id(30)],note:'คาบคอมสอนปกติ',rows:[{roomId:id(20),teacherId:id(31)}]}
 const saved=await api.saveCoverage(id(10),2,draft,null,0);assert.equal(saved.revision,1);assert.equal(saved.note,draft.note)
 assert.equal((await api.listCoverage(id(10),2)).length,1)
 await assert.rejects(api.saveCoverage(id(10),2,draft,null,0),/มีเอกสาร/)
 await assert.rejects(api.saveCoverage(id(10),2,{...draft,rows:[{roomId:id(21),teacherId:id(31)}]},saved.id,1),/ห้อง/)
 await assert.rejects(api.saveCoverage(id(10),2,{...draft,rows:[{roomId:id(20),teacherId:id(32)}]},saved.id,1),/ครู/)
 await assert.rejects(api.listCoverage(id(11),2),/โรงเรียน/)
 session.schoolId=id(2)
 await assert.rejects(api.saveCoverage(id(11),2,draft,saved.id,1),/แก้ไข|ลบ/)
 await assert.rejects(api.deleteCoverage(id(11),2,saved.id,1),/แก้ไข|ลบ/)
 session.schoolId=id(1);session.role='teacher'
 await assert.rejects(api.listCoverage(id(10),2),/สิทธิ์/)
 session.role='admin'
 const concurrent=await Promise.allSettled([api.saveCoverage(id(10),2,draft,saved.id,1),api.saveCoverage(id(10),2,draft,saved.id,1)])
 assert.equal(concurrent.filter(r=>r.status==='fulfilled').length,1,'Exactly one concurrent edit wins')
 await assert.rejects(api.deleteCoverage(id(10),2,saved.id,1),/แก้ไข/)
 const backup=(await db.query('select * from classroom_coverage_documents')).rows
 await api.deleteCoverage(id(10),2,saved.id,2);assert.equal((await api.listCoverage(id(10),2)).length,0)
 await db.query("select backup_restore_insert_batch($1,$2,'classroom_coverage_documents',$3)",[id(1),id(10),JSON.stringify(backup)])
 assert.equal((await api.listCoverage(id(10),2))[0].note,draft.note);
 assert.equal((await api.listCoverage(id(10),2))[0].rows[0].teacherName,'นางสาวครูดูแล','Backup restores names and rooms')
 await assert.rejects(db.query("select backup_restore_insert_batch($1,$2,'classroom_coverage_documents',$3)",[id(2),id(11),JSON.stringify(backup)]),/โรงเรียน|ปีการศึกษา/)
 assert.equal((await db.query("select backup_restore_clear_batch($1,$2,'classroom_coverage_documents',250) as removed",[id(2),id(11)])).rows[0].removed,0)
 assert.equal((await db.query("select backup_restore_clear_batch($1,$2,'classroom_coverage_documents',250) as removed",[id(1),id(10)])).rows[0].removed,1)
 assert.ok(writes.every(table=>table==='classroom_coverage_documents'),'No normal data writes')
 assert.equal((await db.query('select note from class_schedule_slots')).rows[0].note,'unchanged')
 await db.exec('set role anon');await assert.rejects(db.query('select * from classroom_coverage_documents'),/permission denied/);await db.exec('reset role')
 console.log('PASS coverage server + SQL: CRUD, tenant/year/role isolation, validation, duplicate dates, optimistic concurrency, RLS grants, backup restore roundtrip and school isolation, no normal schedule writes')
 }finally{await db.close()}}
test().catch(e=>{console.error(e);process.exitCode=1})
