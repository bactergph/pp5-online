import {levelPeriodTimes} from './schedule-period-profiles'
import {teacherActivityAvailability,teacherActivitiesInClock} from './schedule-teacher-activities'
import {teachingQuotaParts,teachingEventAt} from './schedule-joint-teaching'
import 'server-only'
const lessonTeachers=(l:{teacherId:string|null;teacherIds?:string[]})=>l.teacherIds??(l.teacherId?[l.teacherId]:[])
import { getSession } from '@/lib/session'
import { createServerClient } from '@/lib/supabase'
import { logActivity } from '@/lib/audit'
import { SCHEDULE_EDIT_ROLES, SCHEDULE_TEACHING_ROLES } from '@/lib/schedules'
import { lessonColumns, lessonKey, loadSchedule, loadScheduleConstraints, persistSchedule, requireScheduleClass, type ScheduleSlot } from '@/lib/schedule-store'
import { generate, confirmDraft, cancelDraft, preparation } from '@/lib/schedule-preparation'
import { planScheduleClear, scheduleClearPayload, scheduleClearRooms, type ScheduleClearOptions, type ScheduleClearScope } from './schedule-clear'
import { LEARNER_DEVELOPMENT_KEY } from '@/lib/schedule-activity'
import {activityLockCells} from './schedule-lock-state'
import {roomHasUnlockedActivity} from './schedule-activity-teams'

async function context(yearId: string, semester = 1) {
  const session = await getSession()
  if (!session?.schoolId || !SCHEDULE_EDIT_ROLES.includes(session.role as typeof SCHEDULE_EDIT_ROLES[number])) throw new Error('ไม่มีสิทธิ์แก้ไขตารางเรียน')
  const [data,constraints] = await Promise.all([loadSchedule(session.schoolId,yearId,semester),loadScheduleConstraints(session.schoolId,yearId,semester)])
  return { session, semester, data, constraints }
}
function roomHasPeriod(ctx:Awaited<ReturnType<typeof context>>,roomId:string,period:number){return levelPeriodTimes(ctx.constraints.periodTimes,ctx.data.classrooms.find(room=>room.id===roomId)?.level||'').some(row=>!row.is_break&&row.period===period)}
function cell(day: number, period: number) {
  if (!Number.isInteger(day) || day < 1 || day > 5 || !Number.isInteger(period) || period < 1 || period > 8) throw new Error('วันหรือคาบเรียนไม่ถูกต้อง')
}
async function commit(ctx: Awaited<ReturnType<typeof context>>, year: string, rows: ScheduleSlot[], description: string, unlock = false) {
  for (const lesson of ctx.data.lessons) {
    const used = rows.filter(s=>s.classroom_id===lesson.classroomId&&lessonKey(s)===lesson.id).length
    const before = ctx.data.slots.filter(s=>s.classroom_id===lesson.classroomId&&lessonKey(s)===lesson.id).length
    const target = lesson.activity ? Math.max(lesson.count || 1, before) : lesson.count
    if (used>target && used>before) throw new Error(`${lesson.label} ลงครบ ${target} คาบต่อสัปดาห์แล้ว กรุณานำคาบเดิมออกก่อนเพิ่ม`)
  }
  await persistSchedule(ctx.session.schoolId, year, ctx.data.slots, rows, unlock, ctx.semester)
  await logActivity({ actor: ctx.session, schoolId: ctx.session.schoolId, action: 'update', module: 'schedules', targetType: 'class_schedule', description })
}
export async function moveCell(roomId:string,year:string,fromDay:number,fromPeriod:number,toDay:number,toPeriod:number,expectedLesson:string,semester=1) {
  cell(fromDay,fromPeriod);cell(toDay,toPeriod)
  const ctx=await context(year,semester)
  requireScheduleClass(ctx.data,roomId)
  if(!roomHasPeriod(ctx,roomId,fromPeriod) || !roomHasPeriod(ctx,roomId,toPeriod)) throw Error('คาบนี้ยังไม่ได้ตั้งเวลาเรียน')
  const source=ctx.data.slots.find(s=>s.classroom_id===roomId&&s.day_of_week===fromDay&&s.period===fromPeriod)
  const target=ctx.data.slots.find(s=>s.classroom_id===roomId&&s.day_of_week===toDay&&s.period===toPeriod)
  if(!source || lessonKey(source)!==expectedLesson) throw Error('คาบต้นทางเปลี่ยนแล้ว กรุณาโหลดตารางใหม่')
  if(source.locked || target?.locked) throw Error('กรุณาปลดล็อกคาบก่อนย้าย')
  if(fromDay===toDay&&fromPeriod===toPeriod) return
  if(target && (lessonKey(target)||target.note)) throw Error('คาบปลายทางมีข้อมูลอยู่ กรุณาเลือกคาบว่าง')
  const lesson=ctx.data.lessons.find(l=>l.id===expectedLesson&&l.classroomId===roomId)
  if(!lesson) throw Error('ไม่พบวิชาในห้องนี้')
  if(!ctx.constraints.splitTimes&&lesson.teacherId&&ctx.constraints.blocks.some(b=>b.teacherId===lesson.teacherId&&b.day===toDay&&b.period===toPeriod)) throw Error('ครูล็อกคาบว่างนี้ไว้')
  if(!ctx.constraints.splitTimes&&lesson.teacherId&&ctx.data.slots.some(s=>s!==source&&s.day_of_week===toDay&&s.period===toPeriod&&ctx.data.lessons.find(l=>l.id===lessonKey(s))?.teacherId===lesson.teacherId)) throw Error('ครูมีสอนในคาบปลายทางแล้ว')
  const rows=ctx.data.slots.filter(s=>s!==source&&s!==target)
  rows.push({...source,day_of_week:toDay,period:toPeriod})
  await commit(ctx,year,rows,`ย้ายคาบเรียนจากวัน ${fromDay} คาบ ${fromPeriod} ไปวัน ${toDay} คาบ ${toPeriod}`)
}
export async function saveCell(roomId: string, year: string, day: number, period: number, lesson: string | null, note: string | null, semester = 1, expectedLesson?: string | null) {
  cell(day, period)
  const ctx = await context(year, semester)
  if (!roomHasPeriod(ctx,roomId,period)) throw new Error('คาบนี้ยังไม่ได้ตั้งเวลาเรียน')
  const teacherId = ctx.data.lessons.find(l=>l.id===lesson)?.teacherId
  if (!ctx.constraints.splitTimes && teacherId && ctx.constraints.blocks.some(b=>b.teacherId===teacherId && b.day===day && b.period===period)) throw new Error('ครูล็อกคาบว่างนี้ไว้ กรุณาเลือกคาบอื่น')
  requireScheduleClass(ctx.data, roomId)
  const current = ctx.data.slots.find(s => s.classroom_id === roomId && s.day_of_week === day && s.period === period)
  if(expectedLesson!==undefined && (current?lessonKey(current):null)!==expectedLesson)throw new Error('คาบนี้เปลี่ยนแล้ว กรุณาโหลดตารางล่าสุดก่อนแก้ไข')
  if (current?.locked) throw new Error('กรุณาปลดล็อกคาบก่อนแก้ไข')
  const offering = lesson ? ctx.data.lessons.find(l => l.id === lesson && l.classroomId === roomId) : undefined
  if (lesson && !(offering && (offering.selectable !== false || offering.activity && roomHasUnlockedActivity(ctx.data.activityGroups, roomId, offering.subjectId)))) throw new Error('ไม่พบรายวิชาหรือกิจกรรมในห้องนี้')
  const rows = ctx.data.slots.filter(s => s !== current)
  if (lesson || note?.trim()) { const columns=lessonColumns(lesson); rows.push({ classroom_id: roomId, academic_year_id: year, day_of_week: day, period, ...columns, note: lesson ? columns.note ?? null : note?.trim() || null, locked: false }) }
  await commit(ctx, year, rows, `แก้ไขตารางเรียน วัน ${day} คาบ ${period}`)
  return { ok: true }
}
export async function toggleLock(roomId: string, year: string, day: number, period: number, semester = 1) {
  cell(day, period)
  const ctx = await context(year, semester)
  requireScheduleClass(ctx.data, roomId)
  const existing = ctx.data.slots.find(s => s.classroom_id === roomId && s.day_of_week === day && s.period === period)
  const locked = !existing?.locked
  const rows = ctx.data.slots.filter(s => s !== existing)
  rows.push({ ...(existing || { classroom_id: roomId, academic_year_id: year, day_of_week: day, period, class_subject_id: null, activity_id: null, note: null }), locked })
  await commit(ctx, year, rows, `${locked ? 'ล็อก' : 'ปลดล็อก'}คาบเรียน`, true)
  return { locked }
}

/** Remove only the selected offering's placement, including its lock, atomically. */
export async function removeSubjectCell(roomId:string,year:string,day:number,period:number,expectedLesson:string,semester=1) {
  cell(day,period)
  const ctx=await context(year,semester)
  requireScheduleClass(ctx.data,roomId)
  const current=ctx.data.slots.find(row=>row.classroom_id===roomId&&row.day_of_week===day&&row.period===period)
  if(!expectedLesson||!current||lessonKey(current)!==expectedLesson)throw Error('คาบนี้เปลี่ยนแล้ว กรุณาโหลดตารางล่าสุดก่อนแก้ไข')
  const lesson=ctx.data.lessons.find(item=>item.id===expectedLesson&&item.classroomId===roomId)
  if(!lesson||lesson.activity||current.activity_id)throw Error('คาบนี้เป็นกิจกรรม กรุณาแก้ที่เมนูกิจกรรม')
  if(teachingEventAt(lesson,day,period)!==lesson.id)throw Error('คาบนี้สอนรวม กรุณาเอาคาบออกพร้อมกันทุกห้อง')
  await commit(ctx,year,ctx.data.slots.filter(row=>row!==current),'นำวิชาและล็อกออกจากคาบเรียน',true)
  return {ok:true}
}

export async function teacherAvailability(year: string, semester = 1) {
  const ctx = await context(year,semester)
  const db = createServerClient()
  const {data,error} = await db.from('users').select('id,prefix,full_name').eq('school_id',ctx.session.schoolId).or('is_active.eq.true,email.like.pending-%').in('role',[...SCHEDULE_TEACHING_ROLES]).order('full_name')
  if (error) throw new Error(error.message)
  const { withHomeroomOrder } = await import('@/lib/teacher-homeroom')
  const orderedTeachers = await withHomeroomOrder(db, ctx.session.schoolId || '', data || [])
  const quotaMap=new Map<string,{id:string;teacherId:string;label:string;activity:boolean;target:number;used:number}>()
  for(const l of ctx.data.lessons)for(const teacherId of lessonTeachers(l))for(const part of teachingQuotaParts(l)){const id=part.id,key=id+':'+teacherId,used=ctx.data.slots.filter(s=>lessonKey(s)===l.id&&(part.cell?part.cell===`${s.day_of_week}:${s.period}`:!l.jointTeachingCells?.[`${s.day_of_week}:${s.period}`])).length,target=l.activity?Math.max(part.count,used,1):part.count,existing=quotaMap.get(key);if(existing){existing.target=Math.max(existing.target,target);existing.used=Math.max(existing.used,used);existing.label+=' / '+l.label}else quotaMap.set(key,{id,teacherId,label:l.label,activity:l.activity,target,used})}
  return {classroomLevels:Object.fromEntries(ctx.data.classrooms.map(c=>[c.id,c.level])),quotas:[...quotaMap.values()],teachers:orderedTeachers.map(t=>({id:t.id,name:`${t.prefix||''} ${t.full_name}`.trim(),homeroomLevel:t.homeroomLevel})),blocks:ctx.constraints.manualBlocks??ctx.constraints.blocks,supported:ctx.constraints.blocksSupported,lessons:ctx.data.lessons.filter(l=>!l.activity&&l.selectable!==false).map(l=>({id:l.id,teacherId:l.teacherId,classroomId:l.classroomId,label:l.label})),slots:ctx.data.slots.map(s=>({classroomId:s.classroom_id,day:s.day_of_week,period:s.period,lessonId:lessonKey(s),locked:s.locked})),busy:[...teacherActivityAvailability(ctx.constraints.periodTimes,teacherActivitiesInClock(ctx.data.periodTimes||[])),...ctx.data.slots.flatMap(s=>{const l=ctx.data.lessons.find(l=>l.id===lessonKey(s));return l&&!l.activity?lessonTeachers(l).map(teacherId=>({teacherId,day:s.day_of_week,period:s.period,label:[l.label,l.roomName].filter(Boolean).join(' · '),classroomId:s.classroom_id,lessonId:l.id,locked:s.locked,activity:false,activityFixed:false})):[]}),...activityLockCells(ctx.data.activityGroups||[],ctx.data.lessons,ctx.data.slots).flatMap(cell=>cell.teacherIds.map(teacherId=>({teacherId,day:cell.day,period:cell.period,label:cell.name,classroomId:cell.classroomId,lessonId:cell.lessonId,locked:cell.locked,activity:true,activityFixed:cell.fixed})))]}
}
export async function editTeacherCell(year: string, semester: number, teacherId: string, roomId: string, day: number, period: number, expectedLesson: string|null, lessonId: string|null) {
  cell(day,period)
  const ctx=await context(year,semester)
  requireScheduleClass(ctx.data,roomId)
  const current=ctx.data.slots.find(s=>s.classroom_id===roomId&&s.day_of_week===day&&s.period===period)
  if ((current?lessonKey(current):null)!==expectedLesson) throw new Error('คาบนี้ถูกแก้ไขแล้ว กรุณาโหลดตารางใหม่')
  if(current?.locked)throw new Error('กรุณาปลดล็อกคาบเรียนก่อนแก้ไข')
  const old=current&&ctx.data.lessons.find(l=>l.id===lessonKey(current))
  if(current&&(!old||old.teacherId!==teacherId))throw new Error('คาบนี้ไม่ใช่คาบของครูที่เลือก')
  const next=lessonId&&ctx.data.lessons.find(l=>l.id===lessonId&&l.classroomId===roomId&&l.teacherId===teacherId&&l.selectable!==false)
  if(lessonId&&!next)throw new Error('รายวิชานี้ไม่ได้กำหนดให้ครูสอนในห้องที่เลือก')
  if(!ctx.constraints.splitTimes&&lessonId&&ctx.constraints.blocks.some(b=>b.teacherId===teacherId&&b.day===day&&b.period===period))throw new Error('กรุณาปลดล็อกคาบว่างของครูก่อนเลือกวิชา')
  if(!roomHasPeriod(ctx,roomId,period))throw new Error('คาบนี้ยังไม่ได้ตั้งเวลาเรียน')
  const rows=ctx.data.slots.filter(s=>s!==current)
  if(lessonId){const columns=lessonColumns(lessonId);rows.push({classroom_id:roomId,academic_year_id:year,day_of_week:day,period,...columns,note:columns.note??null,locked:false})}
  await commit(ctx,year,rows,lessonId?'เปลี่ยนวิชาจากตารางสอนครู':'นำวิชาออกจากตารางสอนครู')
  return {ok:true}
}
export async function setTeacherBlock(year: string, semester: number, teacherId: string, day: number, period: number, blocked: boolean) {
  cell(day,period)
  const ctx = await context(year,semester)
  if (period>ctx.constraints.periodCount) throw new Error('คาบนี้ยังไม่ได้ตั้งเวลาเรียน')
  if (!ctx.constraints.blocksSupported) throw new Error('กรุณารันฐานข้อมูล 058_schedule_eight_periods_teacher_blocks.sql ก่อน')
  const {error} = await createServerClient().rpc('set_schedule_teacher_block',{p_school_id:ctx.session.schoolId,p_year_id:year,p_semester:semester,p_teacher_id:teacherId,p_day:day,p_period:period,p_blocked:blocked})
  if (error) throw new Error(error.message)
  await logActivity({actor:ctx.session,schoolId:ctx.session.schoolId,action:'update',module:'schedules',targetType:'teacher_availability',description:`${blocked?'ล็อก':'ปลดล็อก'}คาบว่างครู วัน ${day} คาบ ${period}`})
  return {ok:true}
}
export async function clearRoom(roomId: string, year: string, semester = 1) {
  const ctx = await context(year, semester)
  requireScheduleClass(ctx.data, roomId)
  await commit(ctx, year, ctx.data.slots.filter(s => s.classroom_id !== roomId || s.locked || !s.class_subject_id || !!s.activity_id), 'ล้างคาบรายวิชาที่ไม่ล็อกในห้องเรียน')
  return { ok: true }
}
export async function previewClearScope(year:string,semester:number,scope:ScheduleClearScope,roomId:string,selectedRooms?:string[],options:ScheduleClearOptions={}) {
  const data=await preparation(year,semester),rooms=scheduleClearRooms(data,scope,roomId,selectedRooms),result=planScheduleClear(data,rooms,options)
  return {hash:data.hash,rooms:result.rooms,removed:result.removed,unlockedRemoved:planScheduleClear(data,rooms,{...options,includeLocked:false}).removed,locked:result.locked,extraRooms:result.extraRooms.map(id=>{const room=data.classrooms.find(item=>item.id===id);return room?`${room.level}/${room.name||room.room}`:id})}
}
export async function clearScope(year:string,semester:number,scope:ScheduleClearScope,roomId:string,selectedRooms?:string[],options?:ScheduleClearOptions) {
  if(options){
    const session=await getSession()
    if(!session?.schoolId||session.mustChangePassword||!SCHEDULE_EDIT_ROLES.includes(session.role as typeof SCHEDULE_EDIT_ROLES[number]))throw Error('ไม่มีสิทธิ์แก้ไขตารางเรียน')
    const data=await preparation(year,semester)
    if(!options.expectedHash||data.hash!==options.expectedHash)throw Error('ข้อมูลเปลี่ยนแล้ว กรุณาเปิดหน้าต่างล้างตารางและตรวจสอบใหม่')
    const result=planScheduleClear(data,scheduleClearRooms(data,scope,roomId,selectedRooms),options)
    const saved=await createServerClient().rpc('clear_schedule_placements',{p_school:session.schoolId,p_year:year,p_term:semester,p_hash:data.hash,p_rows:scheduleClearPayload(result.rows),p_config:result.plan,p_unlock:options.includeLocked===true})
    if(saved.error)throw Error(saved.error.code==='PGRST202'?'กรุณาติดตั้งฐานข้อมูล 097_schedule_clear_placements.sql ก่อนใช้งาน':saved.error.message)
    await logActivity({actor:session,schoolId:session.schoolId,action:'update',module:'schedules',targetType:'class_schedule',description:`ล้างคาบ${options.kind==='activities'?'กิจกรรม':'รายวิชา'} ${result.rooms} ห้อง · ${result.removed} คาบ · รวมคาบล็อก ${options.includeLocked===true?'ใช่':'ไม่'}`})
    return {rooms:result.rooms,removed:result.removed}
  }
  const ctx=await context(year,semester)
  if(!['room','level','school','selected'].includes(scope))throw new Error('ขอบเขตการล้างไม่ถูกต้อง')
  const room=requireScheduleClass(ctx.data,roomId)
  if(scope==='selected'&&(!Array.isArray(selectedRooms)||!selectedRooms.length||selectedRooms.some(id=>!ctx.data.classrooms.some(c=>c.id===id))))throw Error('เลือกห้องเรียนในโรงเรียนนี้ก่อนล้างรายวิชา')
  const rooms=ctx.data.classrooms.filter(c=>scope==='selected'?selectedRooms!.includes(c.id):scope==='school'||(scope==='level'?c.level===room.level:c.id===room.id))
  const ids=new Set(rooms.map(c=>c.id))
  const removed=ctx.data.slots.filter(s=>ids.has(s.classroom_id)&&!s.locked&&!!s.class_subject_id&&!s.activity_id)
  await commit(ctx,year,ctx.data.slots.filter(s=>!removed.includes(s)),`ล้างคาบรายวิชา ${scope==='school'?'ทั้งโรงเรียน':scope==='level'?`ระดับชั้น ${room.level}`:scope==='selected'?'ห้องที่เลือก':'รายห้อง'} · ${rooms.length} ห้อง · ${removed.length} คาบ`)
  return {rooms:rooms.length,removed:removed.length}
}
export async function clearTeacher(year:string,semester:number,teacherId:string) {
  const ctx=await context(year,semester)
  if(!teacherId)throw new Error('กรุณาเลือกครู')
  const lessonIds=new Set(ctx.data.lessons.filter(l=>l.teacherId===teacherId&&!l.activity).map(l=>l.id))
  const removed=ctx.data.slots.filter(s=>!s.locked&&lessonIds.has(lessonKey(s)||''))
  await commit(ctx,year,ctx.data.slots.filter(s=>s.locked||!lessonIds.has(lessonKey(s)||'')),`ล้างตารางสอนครู ${teacherId} · ${removed.length} คาบ`)
  return {removed:removed.length}
}
export async function activityLevelOptions(year:string,semester:number) {
  const ctx=await context(year,semester)
  return {levels:[...new Set(ctx.data.classrooms.map(c=>c.level))],activities:[...new Map(ctx.data.lessons.filter(l=>l.activity&&l.selectable!==false).map(l=>[l.subjectId,{id:l.subjectId,name:l.name}])).values()]}
}
export async function scheduleActivityLevel(year:string,semester:number,settingId:string,levels:string[],day:number,period:number){
  cell(day,period)
  const ctx=await context(year,semester)
  if(!levels.length)throw new Error('กรุณาเลือกระดับชั้น')
  if(levels.some(level=>!ctx.data.classrooms.some(c=>c.level===level)))throw new Error('ไม่พบระดับชั้นในโรงเรียนนี้')
  const rooms=ctx.data.classrooms.filter(c=>levels.includes(c.level))
  const rows=[...ctx.data.slots]
  let added=0
  for(const room of rooms){
    if(!roomHasPeriod(ctx,room.id,period))throw new Error(`คาบ ${period} อยู่นอกเวลาเรียนของ ${room.level}`)
    const lesson=ctx.data.lessons.find(l=>l.classroomId===room.id&&l.activity&&l.subjectId===settingId&&l.selectable!==false)
    if(!lesson)throw new Error(`ห้อง ${room.level}/${room.room} ยังไม่มีรายการกิจกรรมนี้`)
    if(lesson.teacherId)throw new Error(`กิจกรรมของห้อง ${room.level}/${room.room} ยังผูกครูอยู่ กรุณานำครูออกก่อน`)
    const existing=rows.find(s=>s.classroom_id===room.id&&s.day_of_week===day&&s.period===period)
    if(existing&&lessonKey(existing)===lesson.id)continue
    if(existing?.locked)throw new Error(`ห้อง ${room.level}/${room.room} ล็อกคาบนี้ไว้ กรุณาปลดล็อกก่อนลงกิจกรรม`)
    if(rows.some(s=>s.classroom_id===room.id&&lessonKey(s)===lesson.id))throw new Error(`กิจกรรมนี้ลงครบแล้วในห้อง ${room.level}/${room.room}`)
    if(existing)rows.splice(rows.indexOf(existing),1)
    const columns=lessonColumns(lesson.id);rows.push({classroom_id:room.id,academic_year_id:year,day_of_week:day,period,...columns,note:columns.note??null,locked:false});added++
  }
  await commit(ctx,year,rows,`ลงกิจกรรมระดับชั้น ${levels.join(', ')} · ${added} ห้อง`)
  return {added,rooms:rooms.length}
}
export async function copyRoom(from: string, to: string, year: string, semester = 1) {
  if (from === to) throw new Error('กรุณาเลือกห้องต้นทางต่างจากห้องปลายทาง')
  const ctx = await context(year, semester)
  requireScheduleClass(ctx.data, from); requireScheduleClass(ctx.data, to)
  const groups = ctx.data.activityGroups || []
  const targets = ctx.data.lessons.filter(l => l.classroomId === to && (!l.activity || !groups.some(group => group.settingId === l.subjectId) || groups.some(group => group.settingId === l.subjectId && group.roomIds.includes(to))))
  const locked = ctx.data.slots.filter(s => s.classroom_id === to && s.locked)
  const rows = ctx.data.slots.filter(s => s.classroom_id !== to || s.locked)
  let copied = 0
  for (const s of ctx.data.slots.filter(s => s.classroom_id === from)) {
    if (locked.some(l => l.day_of_week === s.day_of_week && l.period === s.period)) continue
    const source = ctx.data.lessons.find(l => l.id === lessonKey(s))
    const target = source ? targets.find(l => l.subjectId === source.subjectId && l.activity === source.activity) : null
    if (source && !target) throw new Error(`ห้องปลายทางไม่มี ${source.name} กรุณาเพิ่มรายวิชา/กิจกรรมก่อนคัดลอก`)
    rows.push({ ...s, classroom_id: to, ...lessonColumns(target?.id || null), locked: false }); copied++
  }
  if (!copied) throw new Error('ไม่มีคาบให้คัดลอก หรือคาบปลายทางถูกล็อกทั้งหมด')
  await commit(ctx, year, rows, `คัดลอกตารางเรียน ${copied} คาบ`)
  return { ok: true, copied }
}
export async function autoSchedule(year: string, roomId: string | null, clearFirst: boolean, semester = 1) {
  const ctx = await context(year, semester)
  if (roomId) requireScheduleClass(ctx.data, roomId)
  const scope = new Set(roomId ? [roomId] : ctx.data.classrooms.filter(c => ctx.data.lessons.some(l => l.classroomId === c.id && !l.activity)).map(c => c.id))
  if (!scope.size) throw new Error('ยังไม่มีห้องเรียนที่กำหนดรายวิชาหรือกิจกรรมในปีนี้')
  const skipped = roomId ? [] : ctx.data.classrooms.filter(c => !scope.has(c.id)).map(c => `${c.level}/${c.room}`)
  for (const room of ctx.data.classrooms.filter(c => scope.has(c.id))) {
    if (!ctx.data.lessons.some(l => l.classroomId === room.id && !l.activity)) throw new Error(`${room.level}/${room.room}: ยังไม่กำหนดรายวิชาและครูผู้สอน`)
  }
  // The older board action uses the same block/day rules and final verification
  // as step 7 instead of bypassing them through the legacy single-slot solver.
  const draft = await generate(year, semester, [...scope], clearFirst)
  if (draft.status !== 'complete' || !draft.id) throw Error(draft.issues.find(issue => issue.severity === 'error')?.message || ('message' in draft ? draft.message : '') || 'ยังสร้างตารางที่ตรงเงื่อนไขไม่ได้ กรุณาตรวจที่ขั้นตรวจและจัดตาราง')
  if (draft.locked) { await cancelDraft(draft.id); throw Error('ต้องยืนยันการปลดล็อกคาบกิจกรรม กรุณาสร้างและตรวจฉบับร่างในขั้นตรวจและจัดตาราง') }
  const saved = await confirmDraft(draft.id)
  if (!saved.committed) throw Error('ยังบันทึกตารางไม่สำเร็จ กรุณาโหลดข้อมูลล่าสุด')
  return { ok: true, assigned: draft.assigned, classrooms: scope.size, skipped }
}

export async function activityOptions(year: string, roomId: string, semester = 1) {
  const ctx = await context(year, semester)
  requireScheduleClass(ctx.data, roomId)
  const db = createServerClient()
  const [settings, teachers, offerings] = await Promise.all([
    db.from('evaluation_settings').select('id,label,hours_per_year').eq('school_id', ctx.session.schoolId!).eq('kind', 'activities').eq('education_band', '0').eq('is_active', true).order('sort_order'),
    db.from('users').select('id,prefix,full_name').eq('school_id', ctx.session.schoolId!).eq('is_active', true).in('role', [...SCHEDULE_TEACHING_ROLES]).order('full_name'),
    db.from('class_schedule_activities').select('id,evaluation_setting_id,teacher_id,weekly_periods').eq('classroom_id', roomId).eq('academic_year_id', year),
  ])
  for (const r of [settings, teachers, offerings]) if (r.error) throw new Error(r.error.message)
  const { withHomeroomOrder } = await import('@/lib/teacher-homeroom')
  return { settings: settings.data || [], teachers: await withHomeroomOrder(db, ctx.session.schoolId || '', teachers.data || []), offerings: offerings.data || [] }
}
export async function saveActivity(year: string, roomId: string, settingId: string, teacherId: string, count: number, semester = 1) {
  const ctx = await context(year, semester)
  requireScheduleClass(ctx.data, roomId)
  const opts = await activityOptions(year, roomId)
  const combined = settingId === LEARNER_DEVELOPMENT_KEY
  if ((!combined && !opts.settings.some(s => s.id === settingId)) || !opts.teachers.some(t => t.id === teacherId) || !Number.isInteger(count) || count < 0 || count > 30) throw new Error('กิจกรรม ครู หรือจำนวนคาบไม่ถูกต้อง')
  const existing = opts.offerings.find(a => a.evaluation_setting_id === (combined ? null : settingId))
  if (existing?.teacher_id === teacherId && existing.weekly_periods === count) return { ok: true }
  if (existing && ctx.data.slots.some(s => s.activity_id === existing.id)) throw new Error('กิจกรรมนี้มีในตารางแล้ว กรุณานำคาบกิจกรรมออกจากตารางก่อนเปลี่ยนครูหรือจำนวนคาบ')
  const { error } = await createServerClient().from('class_schedule_activities').upsert({ classroom_id: roomId, academic_year_id: year, evaluation_setting_id: combined ? null : settingId, teacher_id: teacherId, weekly_periods: count }, { onConflict: combined ? 'classroom_id,academic_year_id,activity_key' : 'classroom_id,academic_year_id,evaluation_setting_id' })
  if (combined && error && ['42703','42P10','23502','PGRST204'].includes(error.code)) throw new Error('กรุณารันไฟล์ฐานข้อมูล 054_learner_development_subject.sql ก่อนเพิ่มวิชากิจกรรมพัฒนาผู้เรียน')
  if (error) throw new Error(error.message)
  return { ok: true }
}
