'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase'
import { getSession } from '@/lib/session'
import { logActivity, resolveClassroomSchoolId } from '@/lib/audit'
import { assertPersonalHomeroom, personalHomeroomIds } from '@/lib/personal-data-scope'
import {
  isKindergartenClassLevel,
  normalizeKindergartenScores,
  type KindergartenEvaluationRecord,
  type KindergartenLevelScore,
} from '@/lib/kindergarten'
import type { KindergartenReportSchool, KindergartenReportStudent } from '@/lib/kindergarten-report'

const CAN_EDIT_ROLES = ['district', 'admin', 'principal', 'deputy_principal', 'academic_head', 'teacher']

async function requireKindergartenSession() {
  const session = await getSession(true)
  if (!session?.userId) throw new Error('กรุณาเข้าสู่ระบบก่อนใช้งาน')
  if (session.mustChangePassword) throw new Error('กรุณาเปลี่ยนรหัสผ่านก่อนใช้งาน')
  if (!session.schoolId) throw new Error('กรุณากำหนดโรงเรียนก่อนใช้งาน')
  return {
    userId: session.userId,
    role: session.role,
    schoolId: session.schoolId,
    fullName: session.fullName || '',
  }
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false
  const msg = (error.message || '').toLowerCase()
  return error.code === 'PGRST205' || error.code === '42P01' || msg.includes('kindergarten_evaluations')
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function asNullableInt(value: unknown): number | null {
  const num = asNullableNumber(value)
  return num === null ? null : Math.max(0, Math.round(num))
}

function formatTeacherFullName(row: { prefix?: string | null; full_name?: string | null }): string {
  const name = (row.full_name || '').trim()
  const prefix = (row.prefix || '').trim()
  if (!name) return ''
  if (prefix && !name.startsWith(prefix)) return `${prefix}${name}`
  return name
}

export type KindergartenYearOption = {
  id: string
  year_be: number
  is_active: boolean
}

export type KindergartenClassroomOption = {
  id: string
  level: string
  room: number
}

export async function fetchKindergartenInit() {
  const session = await requireKindergartenSession()
  const db = createServerClient()

  const { data: years, error: yearErr } = await db
    .from('academic_years')
    .select('id, year_be, is_active')
    .eq('school_id', session.schoolId)
    .order('year_be', { ascending: false })

  if (yearErr) throw new Error('โหลดปีการศึกษาไม่สำเร็จ กรุณาลองใหม่')

  const yearList = (years || []) as KindergartenYearOption[]
  const activeYear = yearList.find(y => y.is_active) || yearList[0] || null

  let classrooms: KindergartenClassroomOption[] = []
  if (activeYear) {
    const { data: rooms, error: roomErr } = await db
      .from('classrooms')
      .select('id, level, room')
      .eq('school_id', session.schoolId)
      .eq('academic_year_id', activeYear.id)
      .order('level')
      .order('room')

    if (roomErr) throw new Error('โหลดห้องเรียนอนุบาลไม่สำเร็จ กรุณาลองใหม่')
    const personalRooms = await personalHomeroomIds(session, activeYear.id)
    classrooms = ((rooms || []) as KindergartenClassroomOption[]).filter(
      room => isKindergartenClassLevel(room.level) && (personalRooms === null || personalRooms.includes(room.id)),
    )
  }

  return {
    canEdit: CAN_EDIT_ROLES.includes(session.role),
    years: yearList,
    activeYearId: activeYear?.id || '',
    classrooms,
  }
}

export async function fetchKindergartenClassrooms(academicYearId: string) {
  const session = await requireKindergartenSession()
  const db = createServerClient()

  const { data: rooms, error } = await db
    .from('classrooms')
    .select('id, level, room')
    .eq('school_id', session.schoolId)
    .eq('academic_year_id', academicYearId)
    .order('level')
    .order('room')

  if (error) throw new Error('โหลดห้องเรียนอนุบาลไม่สำเร็จ กรุณาลองใหม่')
  const personalRooms = await personalHomeroomIds(session, academicYearId)
  return ((rooms || []) as KindergartenClassroomOption[]).filter(
    room => isKindergartenClassLevel(room.level) && (personalRooms === null || personalRooms.includes(room.id)),
  )
}

export async function fetchKindergartenEvaluationData(
  classroomId: string,
  academicYearId: string,
  term: 1 | 2,
) {
  const session = await requireKindergartenSession()
  await assertPersonalHomeroom(session, classroomId, academicYearId)
  const schoolId = await resolveClassroomSchoolId(classroomId)
  if (!schoolId || schoolId !== session.schoolId) throw new Error('ไม่มีสิทธิ์เข้าถึงห้องเรียนนี้')
  if (term !== 1 && term !== 2) throw new Error('ภาคเรียนไม่ถูกต้อง')

  const db = createServerClient()
  const [studentsRes, evalRes] = await Promise.all([
    db
      .from('students')
      .select('id, student_number, student_code, prefix, first_name, last_name, status')
      .eq('classroom_id', classroomId)
      .eq('status', 'active')
      .order('student_number', { ascending: true }),
    db
      .from('kindergarten_evaluations')
      .select('student_id, term, scores, weight_kg, height_cm, days_present, days_total, teacher_note')
      .eq('school_id', session.schoolId)
      .eq('classroom_id', classroomId)
      .eq('academic_year_id', academicYearId)
      .eq('term', term),
  ])

  if (studentsRes.error) throw new Error('โหลดรายชื่อนักเรียนไม่สำเร็จ')

  const students = (studentsRes.data || []) as KindergartenReportStudent[]
  if (evalRes.error && isMissingTableError(evalRes.error)) {
    return {
      migrationMissing: true,
      students,
      records: [] as KindergartenEvaluationRecord[],
    }
  }
  if (evalRes.error) throw new Error(evalRes.error.message)

  const records: KindergartenEvaluationRecord[] = ((evalRes.data || []) as Record<string, unknown>[]).map(row => ({
    student_id: String(row.student_id),
    term: Number(row.term) === 2 ? 2 : 1,
    scores: normalizeKindergartenScores(row.scores),
    weight_kg: asNullableNumber(row.weight_kg),
    height_cm: asNullableNumber(row.height_cm),
    days_present: asNullableInt(row.days_present),
    days_total: asNullableInt(row.days_total),
    teacher_note: String(row.teacher_note || ''),
  }))

  return {
    migrationMissing: false,
    students,
    records,
  }
}

export async function saveKindergartenEvaluations(input: {
  classroomId: string
  academicYearId: string
  term: 1 | 2
  rows: Array<{
    student_id: string
    scores: Record<string, KindergartenLevelScore | null>
    weight_kg: number | null
    height_cm: number | null
    days_present: number | null
    days_total: number | null
    teacher_note: string
  }>
}) {
  const session = await requireKindergartenSession()
  if (!CAN_EDIT_ROLES.includes(session.role)) throw new Error('ไม่มีสิทธิ์บันทึกผลประเมินพัฒนาการอนุบาล')
  await assertPersonalHomeroom(session, input.classroomId, input.academicYearId)

  const schoolId = await resolveClassroomSchoolId(input.classroomId)
  if (!schoolId || schoolId !== session.schoolId) throw new Error('ไม่มีสิทธิ์เข้าถึงห้องเรียนนี้')
  if (input.term !== 1 && input.term !== 2) throw new Error('ภาคเรียนไม่ถูกต้อง')

  const db = createServerClient()
  const { data: validStudents, error: studentErr } = await db
    .from('students')
    .select('id')
    .eq('classroom_id', input.classroomId)
  if (studentErr) throw new Error('ตรวจสอบรายชื่อนักเรียนไม่สำเร็จ')

  const allowedIds = new Set((validStudents || []).map(s => String(s.id)))
  const nowIso = new Date().toISOString()

  const payload = (input.rows || [])
    .filter(row => allowedIds.has(row.student_id))
    .map(row => ({
      school_id: session.schoolId,
      academic_year_id: input.academicYearId,
      classroom_id: input.classroomId,
      student_id: row.student_id,
      term: input.term,
      scores: normalizeKindergartenScores(row.scores),
      weight_kg: asNullableNumber(row.weight_kg),
      height_cm: asNullableNumber(row.height_cm),
      days_present: asNullableInt(row.days_present),
      days_total: asNullableInt(row.days_total),
      teacher_note: String(row.teacher_note || '').trim(),
      updated_by: session.userId,
      updated_at: nowIso,
    }))

  if (payload.length === 0) return { ok: true, count: 0 }

  const { error } = await db
    .from('kindergarten_evaluations')
    .upsert(payload, { onConflict: 'classroom_id,academic_year_id,term,student_id' })

  if (error) {
    if (isMissingTableError(error)) {
      throw new Error('ยังไม่ได้ติดตั้งตาราง kindergarten_evaluations กรุณารัน migration 122_kindergarten_evaluations.sql ก่อน')
    }
    throw new Error(error.message)
  }

  await logActivity({
    schoolId: session.schoolId,
    action: 'update',
    module: 'kindergarten',
    targetType: 'classroom',
    targetId: input.classroomId,
    description: `บันทึกผลประเมินพัฒนาการอนุบาล ภาคเรียนที่ ${input.term} จำนวน ${payload.length} คน`,
  })

  revalidatePath('/kindergarten/evaluation')
  revalidatePath('/kindergarten/report')
  return { ok: true, count: payload.length }
}

export async function fetchKindergartenReportData(classroomId: string, academicYearId: string) {
  const session = await requireKindergartenSession()
  await assertPersonalHomeroom(session, classroomId, academicYearId)
  const schoolId = await resolveClassroomSchoolId(classroomId)
  if (!schoolId || schoolId !== session.schoolId) throw new Error('ไม่มีสิทธิ์เข้าถึงห้องเรียนนี้')

  const db = createServerClient()
  const [schoolRes, yearRes, roomRes, studentsRes, evalRes] = await Promise.all([
    db
      .from('schools')
      .select('name, logo_url, department, area_office, district, province, director_name, vice_director_name, acting_director, academic_head_name')
      .eq('id', session.schoolId)
      .maybeSingle(),
    db
      .from('academic_years')
      .select('year_be')
      .eq('id', academicYearId)
      .maybeSingle(),
    db
      .from('classrooms')
      .select('id, level, room, homeroom_teacher_id, homeroom_teacher2_id')
      .eq('id', classroomId)
      .maybeSingle(),
    db
      .from('students')
      .select('id, student_number, student_code, prefix, first_name, last_name')
      .eq('classroom_id', classroomId)
      .eq('status', 'active')
      .order('student_number', { ascending: true }),
    db
      .from('kindergarten_evaluations')
      .select('student_id, term, scores, weight_kg, height_cm, days_present, days_total, teacher_note')
      .eq('school_id', session.schoolId)
      .eq('classroom_id', classroomId)
      .eq('academic_year_id', academicYearId),
  ])

  if (roomRes.error || !roomRes.data) throw new Error('ไม่พบข้อมูลห้องเรียนอนุบาล')
  if (studentsRes.error) throw new Error('โหลดรายชื่อนักเรียนไม่สำเร็จ')

  const roomData = roomRes.data as {
    id: string
    level: string
    room: number
    homeroom_teacher_id: string | null
    homeroom_teacher2_id: string | null
  }
  const teacherIds = [roomData.homeroom_teacher_id, roomData.homeroom_teacher2_id].filter(
    (id): id is string => Boolean(id),
  )

  let homeroomTeachers: string[] = []
  if (teacherIds.length > 0) {
    const { data: tRows } = await db
      .from('users')
      .select('id, prefix, full_name')
      .in('id', teacherIds)
    const map = new Map(
      ((tRows || []) as Array<{ id: string; prefix?: string | null; full_name?: string | null }>).map(t => [
        t.id,
        formatTeacherFullName(t),
      ]),
    )
    homeroomTeachers = teacherIds.map(id => map.get(id) || '').filter(Boolean)
  }

  const migrationMissing = Boolean(evalRes.error && isMissingTableError(evalRes.error))
  const records: KindergartenEvaluationRecord[] = migrationMissing
    ? []
    : ((evalRes.data || []) as Record<string, unknown>[]).map(row => ({
        student_id: String(row.student_id),
        term: Number(row.term) === 2 ? 2 : 1,
        scores: normalizeKindergartenScores(row.scores),
        weight_kg: asNullableNumber(row.weight_kg),
        height_cm: asNullableNumber(row.height_cm),
        days_present: asNullableInt(row.days_present),
        days_total: asNullableInt(row.days_total),
        teacher_note: String(row.teacher_note || ''),
      }))

  return {
    migrationMissing,
    school: (schoolRes.data || { name: 'โรงเรียน' }) as KindergartenReportSchool,
    yearBe: Number((yearRes.data as { year_be?: number } | null)?.year_be || 2569),
    classroom: {
      id: roomData.id,
      level: roomData.level,
      room: roomData.room,
      homeroomTeachers,
    },
    students: (studentsRes.data || []) as KindergartenReportStudent[],
    records,
  }
}
