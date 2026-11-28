import 'server-only'
import {getSession} from './session'
import {createServerClient} from './supabase'
import {SCHEDULE_EDIT_ROLES} from './schedules'
import {prepareCoverage,validateCoverageScope,type CoverageDocument,type CoverageDraft} from './classroom-coverage'

async function scope(year:string,term:number){
  const session=await getSession()
  if(!session?.schoolId||session.mustChangePassword||!SCHEDULE_EDIT_ROLES.includes(session.role as typeof SCHEDULE_EDIT_ROLES[number]))throw Error('ไม่มีสิทธิ์จัดครูดูแลประจำชั้น')
  if(![1,2].includes(term))throw Error('ภาคเรียนไม่ถูกต้อง')
  const db=createServerClient(),owner=await db.from('academic_years').select('id').eq('school_id',session.schoolId).eq('id',year).maybeSingle()
  if(owner.error||!owner.data)throw Error('ไม่พบปีการศึกษาของโรงเรียนนี้')
  return {db,school:session.schoolId}
}
const toDocument=(row:Record<string,unknown>)=>({id:row.id,date:row.date,band:row.band,revision:row.revision,...row.payload as object}) as CoverageDocument
const fail=(error:{message:string}|null)=>{if(error)throw Error(error.message)}
export async function listCoverage(year:string,term:number){
  const {db,school}=await scope(year,term),all:CoverageDocument[]=[]
  for(let from=0;;from+=500){
    const result=await db.from('classroom_coverage_documents').select('*').eq('school_id',school).eq('academic_year_id',year).eq('semester',term).order('date',{ascending:false}).order('id').range(from,from+499)
    fail(result.error);all.push(...(result.data||[]).map(toDocument));if((result.data?.length||0)<500)break
  }
  return all
}
export async function saveCoverage(year:string,term:number,draft:CoverageDraft,id:string|null,revision:number){
  validateCoverageScope(draft.date,term)
  const {db,school}=await scope(year,term)
  const query=()=>db.from('classroom_coverage_documents').select('*').eq('school_id',school).eq('academic_year_id',year).eq('semester',term)
  const old=id?await query().eq('id',id).maybeSingle():null
  if(id&&(old?.error||!old?.data||old.data.revision!==revision))throw Error('เอกสารถูกแก้ไขหรือลบแล้ว กรุณาโหลดรายการล่าสุด')
  const [users,rooms]=await Promise.all([db.from('users').select('id,prefix,full_name').eq('school_id',school),db.from('classrooms').select('id,level,room').eq('school_id',school).eq('academic_year_id',year).eq('schedule_enabled',true)])
  fail(users.error);fail(rooms.error)
  const prepared=prepareCoverage(draft,(users.data||[]).map(t=>({id:t.id,name:`${t.prefix||''}${t.full_name}`})),(rooms.data||[]).map(r=>({id:r.id,label:`${r.level}/${r.room}`})),old?.data?toDocument(old.data):undefined)
  const values={date:prepared.date,band:prepared.band,payload:{absent:prepared.absent,rows:prepared.rows,note:prepared.note},revision:revision+1}
  const result=id?await db.from('classroom_coverage_documents').update(values).eq('id',id).eq('school_id',school).eq('academic_year_id',year).eq('semester',term).eq('revision',revision).select('*').maybeSingle():await db.from('classroom_coverage_documents').insert({...values,school_id:school,academic_year_id:year,semester:term}).select('*').single()
  if(result.error?.code==='23505')throw Error('มีเอกสารของช่วงชั้นนี้ในวันนี้แล้ว กรุณาแก้ไขรายการเดิม')
  fail(result.error);if(!result.data)throw Error('เอกสารถูกแก้ไขแล้ว กรุณาโหลดรายการล่าสุด')
  return toDocument(result.data)
}
export async function deleteCoverage(year:string,term:number,id:string,revision:number){
  const {db,school}=await scope(year,term)
  const result=await db.from('classroom_coverage_documents').delete().eq('school_id',school).eq('academic_year_id',year).eq('semester',term).eq('id',id).eq('revision',revision).select('id')
  fail(result.error);if(!result.data?.length)throw Error('เอกสารถูกแก้ไขหรือลบแล้ว กรุณาโหลดรายการล่าสุด')
}
