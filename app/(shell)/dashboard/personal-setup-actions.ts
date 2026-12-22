'use server'
import { createServerClient } from '@/lib/supabase'
import { getSession } from '@/lib/session'
import { personalScope } from '@/lib/personal-data-scope'
import { membershipLabel, serverRoomLimit } from '@/lib/membership'
import { logActivity } from '@/lib/audit'

function normalizeName(value?: string | null) {
  return (value || '').trim().replace(/\s+/g, ' ').toLowerCase()
}

export type PersonalQuickStartData = {
  planLabel: string
  roomLimit: number
  usedRoomCount: number
  homeroomLimit: number
  school: {
    name: string
    area_office: string
    director_name: string
    academic_head_name: string
  }
  activeYear: { id: string; year_be: number } | null
  rooms: Array<{ id: string; level: string; room: number }>
  selectedHomeroomIds: string[]
  studentCount: number
  totalSubjectCount: number
  mySubjectCount: number
  claimableSubjectCount: number
  steps: {
    schoolDone: boolean
    roomsDone: boolean
    subjectsDone: boolean
  }
}

export async function fetchPersonalQuickStart(): Promise<PersonalQuickStartData | null> {
  const session = await getSession()
  if (!session?.schoolId || session.mustChangePassword || session.role === 'district') return null
  const scope = await personalScope(session).catch(() => null)
  if (!scope) return null

  const db = createServerClient()
  const schoolId = session.schoolId
  const [schoolRes, yearsRes, allRoomsRes, ownerRes, staffRes] = await Promise.all([
    db.from('schools')
      .select('name, area_office, director_name, director_user_id, academic_head_name, academic_head_user_id')
      .eq('id', schoolId)
      .maybeSingle(),
    db.from('academic_years')
      .select('id, year_be, is_active')
      .eq('school_id', schoolId)
      .order('year_be', { ascending: false }),
    db.from('classrooms')
      .select('id, level, room, academic_year_id')
      .eq('school_id', schoolId)
      .order('level')
      .order('room'),
    db.from('users').select('id, full_name').eq('id', session.userId).maybeSingle(),
    db.from('users').select('id, full_name, is_active').eq('school_id', schoolId),
  ])

  const school = schoolRes.data
  const years = yearsRes.data || []
  const activeYear = years.find(y => y.is_active) || years[0] || null
  const allRooms = allRoomsRes.data || []
  const usedRoomCount = new Set(allRooms.map(r => `${String(r.level || '').trim()}/${r.room}`)).size
  const activeRooms = activeYear ? allRooms.filter(r => r.academic_year_id === activeYear.id) : []
  const activeRoomIds = activeRooms.map(r => r.id)
  const selectedHomeroomIds = activeYear
    ? scope.rooms.filter(r => r.academic_year_id === activeYear.id).map(r => r.classroom_id)
    : []

  const ownerNorm = normalizeName(ownerRes.data?.full_name)
  const duplicateOwnerIds = new Set(
    (staffRes.data || [])
      .filter(u => u.id !== session.userId && !u.is_active && ownerNorm && normalizeName(u.full_name) === ownerNorm)
      .map(u => u.id)
  )

  let studentCount = 0
  let totalSubjectCount = 0
  let mySubjectCount = 0
  let claimableSubjectCount = 0
  if (activeRoomIds.length > 0) {
    const [studentsRes, csRes] = await Promise.all([
      db.from('students').select('id', { count: 'exact', head: true }).in('classroom_id', activeRoomIds),
      db.from('class_subjects').select('id, teacher_id').in('classroom_id', activeRoomIds),
    ])
    studentCount = studentsRes.count ?? 0
    totalSubjectCount = (csRes.data || []).length
    for (const row of csRes.data || []) {
      if (row.teacher_id === session.userId) mySubjectCount++
      else if (!row.teacher_id || duplicateOwnerIds.has(String(row.teacher_id))) claimableSubjectCount++
    }
  }

  const schoolDone = Boolean(
    school?.name?.trim() &&
    (school.director_name?.trim() || school.director_user_id || school.academic_head_name?.trim() || school.academic_head_user_id)
  )
  const roomsDone = activeRooms.length > 0 && selectedHomeroomIds.length > 0
  const subjectsDone = totalSubjectCount > 0

  return {
    planLabel: membershipLabel(scope.membership),
    roomLimit: serverRoomLimit(scope.membership) ?? 0,
    usedRoomCount,
    homeroomLimit: scope.limit,
    school: {
      name: school?.name || '',
      area_office: school?.area_office || '',
      director_name: school?.director_name || '',
      academic_head_name: school?.academic_head_name || '',
    },
    activeYear: activeYear ? { id: activeYear.id, year_be: activeYear.year_be } : null,
    rooms: activeRooms.map(r => ({ id: r.id, level: r.level, room: r.room })),
    selectedHomeroomIds,
    studentCount,
    totalSubjectCount,
    mySubjectCount,
    claimableSubjectCount,
    steps: {
      schoolDone,
      roomsDone,
      subjectsDone,
    },
  }
}

export async function savePersonalSchoolBasics(input: {
  name: string
  area_office: string
  director_name: string
  academic_head_name: string
}) {
  const session = await getSession()
  if (!session?.schoolId || session.mustChangePassword) return { error: 'กรุณาเข้าสู่ระบบ' }
  const scope = await personalScope(session).catch(() => null)
  if (!scope) return { error: 'ใช้ได้เฉพาะสมาชิก Pro / Pro Plus ส่วนตัว' }

  const name = (input.name || '').trim()
  if (!name) return { error: 'กรุณากรอกชื่อโรงเรียน' }
  const payload = {
    name,
    area_office: (input.area_office || '').trim(),
    director_name: (input.director_name || '').trim(),
    academic_head_name: (input.academic_head_name || '').trim(),
  }

  const db = createServerClient()
  const { error } = await db.from('schools').update(payload).eq('id', session.schoolId)
  if (error) return { error: error.message }

  try {
    await logActivity({
      actor: session,
      schoolId: session.schoolId,
      action: 'update',
      module: 'school',
      targetType: 'school',
      targetId: session.schoolId,
      targetLabel: name,
      description: 'บันทึกข้อมูลโรงเรียนและผู้ลงนาม (ตัวช่วยเริ่มใช้งาน Pro)',
    })
  } catch { /* ignore audit error */ }

  return { error: null }
}

export async function claimMyPersonalSubjects(yearId: string) {
  const session = await getSession()
  if (!session?.schoolId || session.mustChangePassword) return { error: 'กรุณาเข้าสู่ระบบ', claimed: 0 }
  const scope = await personalScope(session).catch(() => null)
  if (!scope) return { error: 'ใช้ได้เฉพาะสมาชิก Pro / Pro Plus ส่วนตัว', claimed: 0 }

  const db = createServerClient()
  const schoolId = session.schoolId
  const [roomsRes, ownerRes, staffRes] = await Promise.all([
    db.from('classrooms').select('id').eq('school_id', schoolId).eq('academic_year_id', yearId),
    db.from('users').select('id, full_name').eq('id', session.userId).maybeSingle(),
    db.from('users').select('id, full_name, is_active').eq('school_id', schoolId),
  ])
  const roomIds = (roomsRes.data || []).map(r => r.id)
  if (!roomIds.length) return { error: null, claimed: 0 }

  const ownerNorm = normalizeName(ownerRes.data?.full_name)
  const duplicateOwnerIds = new Set(
    (staffRes.data || [])
      .filter(u => u.id !== session.userId && !u.is_active && ownerNorm && normalizeName(u.full_name) === ownerNorm)
      .map(u => u.id)
  )

  const { data: csRows, error: readErr } = await db
    .from('class_subjects')
    .select('id, teacher_id')
    .in('classroom_id', roomIds)
  if (readErr) return { error: readErr.message, claimed: 0 }

  const targetIds = (csRows || [])
    .filter(row => !row.teacher_id || duplicateOwnerIds.has(String(row.teacher_id)))
    .map(row => row.id)
  if (!targetIds.length) return { error: null, claimed: 0 }

  const { error: updateErr } = await db
    .from('class_subjects')
    .update({ teacher_id: session.userId })
    .in('id', targetIds)
  if (updateErr) return { error: updateErr.message, claimed: 0 }

  try {
    await logActivity({
      actor: session,
      schoolId,
      action: 'update',
      module: 'class_subjects',
      targetType: 'academic_year',
      targetId: yearId,
      description: `ผูกผู้สอนเป็นบัญชีหลักอัตโนมัติ ${targetIds.length} วิชา`,
      metadata: { count: targetIds.length },
    })
  } catch { /* ignore audit error */ }

  return { error: null, claimed: targetIds.length }
}
