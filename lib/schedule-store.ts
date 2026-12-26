import {effectiveSchedulePlan,scheduleRoomEnabled} from './schedule-room-state'
import {hasPeriodProfiles} from './schedule-period-profiles'
import {teacherActivityBlocks,withTeacherActivityClock,type TeacherScheduleActivity} from './schedule-teacher-activities'
import {DEFAULT_PERIOD_TIMES,type PeriodTimeRow} from './schedule-helpers'
import 'server-only'
import {withJointTeachingGroups,type JointTeachingGroup} from './schedule-joint-teaching'
import { activityTeachers, type ActivityTeam } from './schedule-activity-teams'
import { createServerClient } from '@/lib/supabase'
import { weeklyHoursFromYear } from '@/lib/schedule-helpers'
import { assignScheduledUnits, readContentUnitRows, scheduledLessonId, type ContentUnit } from '@/lib/class-subject-offer'
import { isSecondaryClassLevel } from './class-level'
import { selectClassSubjectOfferings } from './class-subject-term'

function weeklyCount(level: string, credits: unknown, hours: unknown) {
  const text = (level || '').trim()
  const secondary = /^ม\.?\s*[1-6]\b/i.test(text) || /มัธยม/i.test(text)
  const value = Number(credits)
  if (secondary && Number.isFinite(value) && value > 0 && Number.isInteger(value * 2)) return value * 2
  return Number(hours) > 0 ? weeklyHoursFromYear(Number(hours)) : 0
}

export async function loadScheduleConstraints(schoolId: string, yearId: string, semester: number) {
  const db = createServerClient()
  const [times, blocks, plan] = await Promise.all([
    db.from('school_period_times').select('period,label,start_time,end_time,is_break,sort_order,profiles').eq('school_id',schoolId).order('sort_order'),
    db.from('schedule_teacher_blocks').select('teacher_id,day_of_week,period').eq('school_id',schoolId).eq('academic_year_id',yearId).eq('semester',semester),
    db.from('schedule_plans').select('config').eq('school_id',schoolId).eq('academic_year_id',yearId).eq('semester',semester).maybeSingle(),
  ])
  if (times.error) throw new Error(times.error.message)
  if (plan.error && !['42P01','PGRST205'].includes(plan.error.code)) throw new Error(plan.error.message)
  if (blocks.error && !['42P01','PGRST205'].includes(blocks.error.code)) throw new Error(blocks.error.message)
  const periodTimes=(times.data?.length?times.data:DEFAULT_PERIOD_TIMES) as PeriodTimeRow[]
  const periodCount = periodTimes.filter(time=>!time.is_break).length
  const manualBlocks=(blocks.data || []).map(b=>({teacherId:b.teacher_id,day:b.day_of_week,period:b.period}))
  const activities=(plan.data?.config as {teacherActivities?:TeacherScheduleActivity[]}|null)?.teacherActivities||[]
  return {periodTimes,splitTimes:hasPeriodProfiles(periodTimes),periodCount, blocks:[...manualBlocks,...teacherActivityBlocks(periodTimes,activities)],manualBlocks,blocksSupported:!blocks.error}
}
import { LEARNER_DEVELOPMENT_KEY, LEARNER_DEVELOPMENT_NAME } from '@/lib/schedule-activity'

export type ScheduleSlot = {
  classroom_id: string; academic_year_id: string; day_of_week: number; period: number
  class_subject_id: string | null; activity_id: string | null; note: string | null; locked: boolean
  content_unit?: number | null
}
export type ScheduleLesson = {
  classroomLevel?:string;
  id: string; classroomId: string; teacherId: string | null; count: number; label: string
  sourceHours?: number; subjectId: string; code: string; name: string; fullName?: string; subjectGroup?: string; subjectType?: string; teacherName: string; roomName?: string; activity: boolean; teacherOptional?: boolean; selectable?: boolean; teacherIds?:string[]; activityGroupId?:string;jointTeachingCells?:Record<string,string>
  offeringId?: string; mainTeacherId?: string | null; subjectTitle?: string; contentUnits?: ContentUnit[]
}
export const slotFields = 'classroom_id,academic_year_id,day_of_week,period,class_subject_id,activity_id,note,locked'
export const lessonKey = (row: ScheduleSlot) => scheduledLessonId(row)
export function lessonColumns(id: string | null) {
  const unit = id?.match(/^([0-9a-f-]{36})#([01])$/i)
  return { class_subject_id: unit ? unit[1] : id && !id.startsWith('activity:') ? id : null, activity_id: id?.startsWith('activity:') ? id.slice(9) : null, ...(unit ? { note: `unit:${unit[2]}` } : {}) }
}
// PostgREST caps a response at 1,000 rows; a whole-school timetable may be larger.
async function readAll<T>(query: { range(from: number, to: number): PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }> }) {
  const data: T[] = []
  for (let offset = 0; ; offset += 500) {
    const page = await query.range(offset, offset + 499)
    if (page.error) return { data: null, error: page.error }
    data.push(...(page.data || []))
    if ((page.data?.length || 0) < 500) return { data, error: null }
  }
}
async function readTermSlots(ids: string[], yearId: string, semester: number) {
  const query = () => createServerClient().from('class_schedule_slots').select(slotFields).in('classroom_id', ids).eq('academic_year_id', yearId).order('classroom_id').order('day_of_week').order('period')
  const result = await readAll(query().eq('semester', semester))
  if (result.error && ['42703', 'PGRST204'].includes(result.error.code || '') && result.error.message.includes('semester')) {
    if (semester === 1) return { ...await readAll(query()), legacy: true }
    throw new Error('กรุณารันไฟล์ฐานข้อมูล 057_schedule_semesters.sql เพื่อเปิดใช้ตารางแยกภาคเรียน')
  }
  return { ...result, legacy: false }
}
export async function loadSchedule(schoolId: string | null, yearId: string, semester = 1) {
  if (semester !== 1 && semester !== 2) throw new Error('ภาคเรียนไม่ถูกต้อง')
  if (!schoolId) throw new Error('กรุณาเลือกโรงเรียน')
  const db = createServerClient()
  const year = await db.from('academic_years').select('id').eq('id', yearId).eq('school_id', schoolId).maybeSingle()
  if (year.error || !year.data) throw new Error('ไม่พบปีการศึกษาในโรงเรียนนี้')
  const rooms = await readAll(db.from('classrooms').select('id,level,room,schedule_enabled').eq('school_id', schoolId).eq('academic_year_id', yearId).order('level').order('room').order('id'))
  if (rooms.error) throw new Error(rooms.error.message)
  const allClassrooms = rooms.data || []
  const classrooms=allClassrooms.filter(scheduleRoomEnabled)
  if (!allClassrooms.length) return { allClassrooms,classrooms, lessons: [] as ScheduleLesson[], slots: [] as ScheduleSlot[], activityGroups: [] as ActivityTeam[], teacherNames: {} as Record<string, string> }
  const ids = allClassrooms.map(c => c.id)
  const subjectQuery = () => db.from('class_subjects').select('*,subjects(code,name,short_name,hours_per_year,credits,subject_group,type)').in('classroom_id', ids).eq('academic_year_id', yearId).order('id')
  const readSubjects = async () => {
    let subjects = await readAll(subjectQuery().in('semester', [0, semester]))
    if (subjects.error && /semester/.test(subjects.error.message)) subjects = await readAll(subjectQuery())
    return subjects
  }
  // These scoped reads are independent. Do not wait for every subject page
  // before starting the school's activity, timetable and teacher reads.
  const [subjects, activities, slots, teachers] = await Promise.all([
    readSubjects(),
    readAll(db.from('class_schedule_activities').select('id,classroom_id,evaluation_setting_id,teacher_id,weekly_periods,evaluation_settings(label,short_label,is_active,sort_order,education_band)').in('classroom_id', ids).eq('academic_year_id', yearId).order('id')),
    readTermSlots(ids, yearId, semester),
    readAll(db.from('users').select('id,prefix,full_name').eq('school_id', schoolId).order('id')),
  ])
  for (const r of [subjects, activities, slots, teachers]) if (r.error) {
    if (r.error.code === 'PGRST205' || r.error.code === '42703') throw new Error('ระบบตารางเรียนยังไม่พร้อม กรุณาให้ผู้ดูแลรันไฟล์ฐานข้อมูล 057_schedule_semesters.sql ก่อน')
    throw new Error(`โหลดตารางเรียนไม่สำเร็จ: ${r.error.message}`)
  }
  const levels = new Map(allClassrooms.map(c => [c.id, c.level]))
  const names = new Map((teachers.data || []).map(t => [t.id, `${t.prefix || ''} ${t.full_name}`.trim()]))
  const labels = new Map(classrooms.map(c => [c.id, `${c.level}/${c.room}`]))
  const subjectRows = (subjects.data || []).filter(row => row.semester == null || Number(row.semester) === 0 || Number(row.semester) === semester)
  const exactOfferingIds = new Set(subjectRows.filter(row => Number(row.semester) === semester).map(row => row.id))
  const placedIds = new Set((slots.data || []).map(row => row.class_subject_id).filter((id): id is string => !!id))
  const roomSubjects = new Map<string, typeof subjectRows>()
  const placedSubjects = new Set<string>()
  for (const row of subjectRows) {
    const group = roomSubjects.get(row.classroom_id) || []
    group.push(row)
    roomSubjects.set(row.classroom_id, group)
    if (placedIds.has(row.id)) placedSubjects.add(`${row.classroom_id}:${row.subject_id}`)
  }
  const visibleOfferingIds = new Set(Array.from(roomSubjects).flatMap(([id, rows]) =>
    selectClassSubjectOfferings(rows, levels.get(id), semester, placedIds)
      .filter(row => placedIds.has(row.id) || !placedSubjects.has(`${row.classroom_id}:${row.subject_id}`))
      .map(row => row.id),
  ))
  let lessons: ScheduleLesson[] = subjectRows.map(row => {
    const s = Array.isArray(row.subjects) ? row.subjects[0] : row.subjects
    const units = readContentUnitRows(row.content_units)
    const lesson: ScheduleLesson = { id: row.id, classroomId: row.classroom_id, teacherId: row.teacher_id, count: weeklyCount(levels.get(row.classroom_id) || '', s?.credits, s?.hours_per_year),
      label: `${labels.get(row.classroom_id)} · ${s?.name || ''}`, sourceHours: s?.hours_per_year || 0, subjectId: row.subject_id, code: s?.code || '',
      name: s?.short_name || s?.name || '', fullName:s?.name||'',subjectGroup:s?.subject_group||'',subjectType:s?.type||'พื้นฐาน',teacherName: names.get(row.teacher_id) || '', roomName: row.room_name || "", activity: false,
      offeringId: row.id, mainTeacherId: row.teacher_id, subjectTitle: s?.name || s?.short_name || '', contentUnits: units }
    return lesson
  })
  for (const row of activities.data || []) {
    const a = Array.isArray(row.evaluation_settings) ? row.evaluation_settings[0] : row.evaluation_settings
    const name = row.evaluation_setting_id ? a?.label || a?.short_label || '' : LEARNER_DEVELOPMENT_NAME
    const isCanonicalBand = !a?.education_band || a.education_band === '0'
    lessons.push({ id: `activity:${row.id}`, classroomId: row.classroom_id, teacherId: row.teacher_id, count: 0,
      label: `${labels.get(row.classroom_id)} · ${name}`, subjectId: row.evaluation_setting_id || LEARNER_DEVELOPMENT_KEY, code: '',
      teacherOptional: true, selectable: !!row.evaluation_setting_id && !!a?.is_active && isCanonicalBand, name, teacherName: names.get(row.teacher_id) || '', activity: true })
  }
  const planResult = await db.from('schedule_plans').select('config').eq('school_id',schoolId).eq('academic_year_id',yearId).eq('semester',semester).maybeSingle()
  if (planResult.error && !['42P01','PGRST205'].includes(planResult.error.code)) throw new Error(planResult.error.message)
  const plan = planResult.data?.config as {rules?:Record<string,import('./schedule-planning').LessonRule>;rooms?:{id:string;name:string}[];activityGroups?:ActivityTeam[];teachingGroups?:JointTeachingGroup[];teacherActivities?:TeacherScheduleActivity[]} | undefined
  for (const lesson of lessons) {
    if (lesson.activity) continue
    const parentRule = plan?.rules?.[lesson.id]
    if (parentRule && Number.isInteger(parentRule.count) && parentRule.count > 0) lesson.count = parentRule.count
  }
  lessons = lessons.flatMap(lesson => splitOfferingLesson(lesson, lesson.contentUnits || [], names))
  // Catalogue triggers create zero-count activity rows for every classroom.
  // Once an activity is assigned through this term's groups, those placeholder
  // rows must not become selectable lessons in rooms outside the assignment.
  // Keep the rows themselves so existing timetable references remain readable.
  const assignedActivitySettings = new Set((plan?.activityGroups || []).map(group => group.settingId))
  for (const lesson of lessons) {
    lesson.classroomLevel=levels.get(lesson.classroomId)||''
    if (lesson.activity && assignedActivitySettings.has(lesson.subjectId)) lesson.selectable=false
    const group=lesson.activity?plan?.activityGroups?.find(g=>g.settingId===lesson.subjectId&&g.roomIds.includes(lesson.classroomId)):undefined
    if(group){lesson.teacherIds=activityTeachers(group,lesson.classroomId);lesson.teacherId=null;lesson.teacherName=lesson.teacherIds.map(id=>names.get(id)||'').join(', ');lesson.activityGroupId=group.mode==='joint'?group.id:undefined;lesson.count=group.weeklyPeriods;lesson.selectable=false}
    const ownRule=plan?.rules?.[lesson.id]
    const parentRule=plan?.rules?.[lesson.id.split('#')[0]]
    if(ownRule)lesson.count=ownRule.count
    else if(!lesson.id.includes('#')&&parentRule)lesson.count=parentRule.count
    const roomRule=ownRule||parentRule
    if(roomRule?.roomId)lesson.roomName=plan?.rooms?.find(room=>room.id===roomRule.roomId)?.name||lesson.roomName||''
  }
  assignScheduledUnits((slots.data || []) as ScheduleSlot[], lessons)
  const otherTerm = semester === 1 ? 2 : 1
  const otherPlan = await db.from('schedule_plans').select('config').eq('school_id',schoolId).eq('academic_year_id',yearId).eq('semester',otherTerm).maybeSingle()
  if (otherPlan.error && !['42P01','PGRST205'].includes(otherPlan.error.code)) throw new Error(otherPlan.error.message)
  const otherRules = new Set(Object.keys((otherPlan.data?.config as {rules?:Record<string,unknown>} | undefined)?.rules || {}))
  const thisRules = new Set(Object.keys(plan?.rules || {}))
  const bell=await db.from('school_period_times').select('period,label,start_time,end_time,is_break,sort_order,profiles').eq('school_id',schoolId).order('sort_order')
  if(bell.error)throw Error(bell.error.message)
  const periodTimes=withTeacherActivityClock((bell.data?.length?bell.data:DEFAULT_PERIOD_TIMES) as PeriodTimeRow[],plan?.teacherActivities)
  const ruleOwned = (rules: Set<string>, id: string) => rules.has(id) || rules.has(id.split('#')[0])
  const visible = lessons.filter(lesson => {
    if (lesson.activity) return true
    const offeringId = lesson.offeringId || lesson.id
    if (!visibleOfferingIds.has(offeringId)) return false
    if (placedIds.has(offeringId) || exactOfferingIds.has(offeringId) || !isSecondaryClassLevel(levels.get(lesson.classroomId))) return true
    return !(ruleOwned(otherRules, lesson.id) && !ruleOwned(thisRules, lesson.id))
  })
  const storedPlan={days:[1,2,3,4,5],rooms:[],rules:{},reduceGaps:false,maxContinuous:0,...plan} as import('./schedule-planning').SchedulePlan
  const effective=effectiveSchedulePlan(storedPlan,allClassrooms,lessons),activeIds=new Set(classrooms.map(room=>room.id))
  return { allClassrooms,storedPlan,allLessonRooms:lessons.map(lesson=>({id:lesson.id,classroomId:lesson.classroomId})),periodTimes, classrooms, lessons: withJointTeachingGroups(visible.filter(lesson=>activeIds.has(lesson.classroomId)),effective), slots: ((slots.data || []) as ScheduleSlot[]).filter(slot=>activeIds.has(slot.classroom_id)), activityGroups: effective.activityGroups || [], teacherNames: Object.fromEntries(names), semesterSupported: !slots.legacy }
}

function splitOfferingLesson(lesson: ScheduleLesson, units: ContentUnit[], names: Map<string, string>) {
  const base = { ...lesson, offeringId: lesson.offeringId || lesson.id, mainTeacherId: lesson.mainTeacherId ?? lesson.teacherId, subjectTitle: lesson.subjectTitle || lesson.fullName || lesson.name, contentUnits: units }
  const ready = units.length > 0 && units.every(unit => unit.periods > 0) && units.reduce((sum, unit) => sum + unit.periods, 0) === base.count
  if (!ready) return [base]
  const room = base.label.split(' · ')[0]
  return units.map((unit, index) => {
    const teacherId = unit.useMainTeacher ? base.teacherId : unit.teacherId
    return { ...base, id: `${base.id}#${index}`, teacherId, teacherName: names.get(teacherId || '') || '', count: unit.periods, name: unit.name, fullName: unit.name, label: `${room} · ${unit.name}` }
  })
}

function persistedSlots(rows: ScheduleSlot[]) {
  return rows.map(({ content_unit: _unit, ...row }) => row)
}

export async function persistSchedule(schoolId: string | null, yearId: string, before: ScheduleSlot[], after: ScheduleSlot[], allowUnlock = false, semester = 1) {
  if(schoolId){const {validateManualPlan}=await import('./schedule-plan-validation');await validateManualPlan(schoolId,yearId,semester,before,after)}
  const { error } = await createServerClient().rpc('save_school_schedule_term', {
    p_school_id: schoolId, p_year_id: yearId, p_expected: persistedSlots(before), p_rows: persistedSlots(after), p_allow_unlock: allowUnlock, p_semester: semester,
  })
  if (error?.code === 'PGRST202') {
    if (semester !== 1) throw new Error('กรุณารันไฟล์ฐานข้อมูล 057_schedule_semesters.sql ก่อนบันทึกเทอม 2')
    const legacy = await createServerClient().rpc('save_school_schedule', { p_school_id: schoolId, p_year_id: yearId, p_expected: before, p_rows: after, p_allow_unlock: allowUnlock })
    if (legacy.error) throw new Error(legacy.error.message)
  } else if (error) throw new Error(error.message)
}

export function requireScheduleClass(data: Awaited<ReturnType<typeof loadSchedule>>, classroomId: string) {
  const room = data.classrooms.find(c => c.id === classroomId)
  if (!room) throw new Error('ไม่พบห้องเรียนในโรงเรียนและปีการศึกษานี้')
  return room
}
