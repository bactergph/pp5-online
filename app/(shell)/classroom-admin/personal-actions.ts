'use server'
import {createServerClient} from '@/lib/supabase'
import {getSession} from '@/lib/session'
import {readMembership} from '@/lib/member-plan'
import {personalHomeroomLimit,serverRoomLimit,membershipLabel} from '@/lib/membership'

export async function fetchPersonalHomeroomSettings(){
  const session=await getSession()
  if(!session?.schoolId||session.mustChangePassword)throw Error('กรุณาเข้าสู่ระบบ')
  if(session.role==='district')return null
  const membership=await readMembership(session.schoolId),limit=personalHomeroomLimit(membership)
  if(limit===null)return null
  if(!limit)throw Error('แพ็กเกจนี้ไม่มีสิทธิ์งานประจำชั้น')
  const db=createServerClient()
  const [owner,years,rooms,selected]=await Promise.all([
    db.from('schools').select('membership_owner_id').eq('id',session.schoolId).maybeSingle(),
    db.from('academic_years').select('id,year_be,is_active').eq('school_id',session.schoolId).order('year_be',{ascending:false}),
    db.from('classrooms').select('id,level,room,academic_year_id').eq('school_id',session.schoolId).order('level').order('room'),
    db.from('personal_homeroom_rooms').select('classroom_id,academic_year_id').eq('school_id',session.schoolId),
  ])
  if(owner.error||owner.data?.membership_owner_id!==session.userId)throw Error('บัญชีส่วนตัวใช้ได้เฉพาะเจ้าของสมาชิก')
  if(years.error||rooms.error||selected.error)throw Error('โหลดห้องประจำชั้นไม่สำเร็จ กรุณาตรวจ SQL 087 หรือลองใหม่')
  const roomRows=rooms.data||[]
  const usedRoomCount=new Set(roomRows.map(r=>`${String(r.level||'').trim()}/${r.room}`)).size
  return {
    limit,
    roomLimit:serverRoomLimit(membership),
    usedRoomCount,
    label:membershipLabel(membership),
    years:years.data||[],
    rooms:roomRows,
    selected:selected.data||[],
  }
}
export async function savePersonalHomeroomSettings(yearId:string,roomIds:string[]){
  const session=await getSession()
  if(!session?.schoolId||session.mustChangePassword)return {error:'กรุณาเข้าสู่ระบบ'}
  const membership=await readMembership(session.schoolId),limit=personalHomeroomLimit(membership)
  if(limit===null||!limit)return {error:'ใช้ได้เฉพาะสมาชิก Pro / Pro Plus ส่วนตัว'}
  if(!Array.isArray(roomIds)||roomIds.some(id=>typeof id!=='string')||new Set(roomIds).size!==roomIds.length||roomIds.length>limit)return {error:`เลือกห้องประจำชั้นได้ไม่เกิน ${limit} ห้อง`}
  const db=createServerClient()
  const {error}=await db.rpc('set_personal_homeroom_rooms',{p_school:session.schoolId,p_actor:session.userId,p_year:yearId,p_rooms:roomIds})
  if(!error&&roomIds.length){
    await db.from('classrooms').update({homeroom_teacher_id:session.userId}).eq('school_id',session.schoolId).eq('academic_year_id',yearId).in('id',roomIds).is('homeroom_teacher_id',null).then(()=>{},()=>{})
  }
  return {error:error?.message||null}
}
export async function togglePersonalHomeroomRoom(yearId:string,classroomId:string){
  const session=await getSession()
  if(!session?.schoolId||session.mustChangePassword)return {error:'กรุณาเข้าสู่ระบบ',selected:[] as string[]}
  const membership=await readMembership(session.schoolId),limit=personalHomeroomLimit(membership)
  if(limit===null||!limit)return {error:'ใช้ได้เฉพาะสมาชิก Pro / Pro Plus ส่วนตัว',selected:[] as string[]}
  const db=createServerClient()
  const {data:existing,error:readError}=await db.from('personal_homeroom_rooms').select('classroom_id').eq('school_id',session.schoolId).eq('academic_year_id',yearId)
  if(readError)return {error:'โหลดห้องประจำชั้นไม่สำเร็จ',selected:[] as string[]}
  const current=(existing||[]).map(r=>String(r.classroom_id))
  const has=current.includes(classroomId)
  let next:string[]
  if(has){
    next=current.filter(id=>id!==classroomId)
  }else if(limit===1){
    next=[classroomId]
  }else if(current.length<limit){
    next=[...current,classroomId]
  }else{
    return {error:`เลือกห้องประจำชั้นครบ ${limit} ห้องแล้ว กรุณายกเลิกห้องเดิมก่อน หรือเลือกผ่านปุ่ม “เลือกห้องประจำชั้น”`,selected:current}
  }
  const saved=await savePersonalHomeroomSettings(yearId,next)
  return {error:saved.error,selected:saved.error?current:next}
}
