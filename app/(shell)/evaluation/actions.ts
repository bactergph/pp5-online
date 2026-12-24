'use server'

import { isSecondaryClassLevel } from '@/lib/class-level'
import { secondaryActivityRows, type AcademicBand } from '@/lib/secondary-academic'
import { createServerClient } from '@/lib/supabase'
import { getSession } from '@/lib/session'
import { academicTermForDate } from '@/lib/academic-term'
import { dailyAttendanceToday } from '@/lib/daily-attendance'
import { logActivity, resolveClassroomSchoolId } from '@/lib/audit'
import {assertPersonalHomeroom,personalHomeroomIds} from '@/lib/personal-data-scope'
import {
  EVALUATION_DEFAULT_SETTINGS,
  activeEvaluationSettings,
  activeScorableEvaluationSettings,
  characterDefaultSettingsForBand,
  educationBandFromClassroomLevel,
  evaluationBandForKind,
  evaluationStoredFieldKeys,
  isBandedEvaluationKind,
  normalizeEvaluationSetting,
  readingDefaultSettingsForBand,
  type EducationBand,
  type EvaluationKind,
  type EvaluationSetting,
} from '@/lib/evaluation-settings'

export type { EvaluationKind } from '@/lib/evaluation-settings'

type EvaluationRowInput = {
  student_id: string
  values: Record<string, number | string | null>
}

type CustomScoreRow = {
  student_id: string
  field_key: string
  value_score: number | null
  value_text: string | null
}

const CAN_EDIT = ['admin', 'district', 'academic_head', 'deputy_principal', 'teacher']

async function requireSession() {
  const session = await getSession()
  if (!session || session.mustChangePassword) throw new Error('ไม่มีสิทธิ์')
  return session
}

function resultLevel(total: number, max: number) {
  const percent = max > 0 ? (total / max) * 100 : 0
  if (percent >= 80) return 'ดีเยี่ยม'
  if (percent >= 65) return 'ดี'
  if (percent >= 50) return 'ผ่าน'
  return 'ไม่ผ่าน'
}

function defaultSettingsForKind(kind: EvaluationKind, educationBand?: EducationBand): EvaluationSetting[] {
  if (kind === 'character') {
    return characterDefaultSettingsForBand((educationBand || '1') as EducationBand) as EvaluationSetting[]
  }
  if (kind === 'reading') {
    return readingDefaultSettingsForBand((educationBand || '1') as EducationBand) as EvaluationSetting[]
  }
  return EVALUATION_DEFAULT_SETTINGS[kind] as EvaluationSetting[]
}

async function fetchSettingsForSchool(schoolId: string, kind: EvaluationKind, educationBand?: EducationBand) {
  const band = evaluationBandForKind(kind, educationBand)
  const db = createServerClient()
  const { data, error } = await db.from('evaluation_settings')
    .select('id, kind, field_key, label, short_label, description, group_label, sort_order, is_active, score_type, max_score, is_required, hours_per_year, rubric_levels, education_band')
    .eq('school_id', schoolId)
    .eq('kind', kind)
    .eq('education_band', band)
    .order('sort_order')

  if (error) {
    return {
      settings: defaultSettingsForKind(kind, educationBand),
      error: error.message.includes('evaluation_settings') ? 'ยังไม่ได้ติดตั้งตาราง evaluation_settings กรุณา apply migration 016_evaluation_settings.sql' : error.message,
    }
  }

  if (!data?.length) {
    if (kind === 'activities') {
      const legacy = await db.from('evaluation_settings')
        .select('id, kind, field_key, label, short_label, description, group_label, sort_order, is_active, score_type, max_score, is_required, hours_per_year, rubric_levels, education_band')
        .eq('school_id', schoolId)
        .eq('kind', 'activities')
        .eq('education_band', '0')
        .order('sort_order')
      if (!legacy.error && legacy.data?.length) {
        return { settings: legacy.data.map(row => normalizeEvaluationSetting({ ...(row as EvaluationSetting), kind })), error: null }
      }
    }
    return {
      settings: defaultSettingsForKind(kind, educationBand),
      error: null,
    }
  }

  return { settings: (data || []).map(row => normalizeEvaluationSetting({ ...(row as EvaluationSetting), kind })), error: null }
}

export async function fetchEvaluationInit(band?: AcademicBand) {
  const session = await requireSession()
  const db = createServerClient()
  const { data, error } = await db.from('academic_years')
    .select('id, year_be, is_active, term1_start_date, term1_end_date, term2_start_date, term2_end_date')
    .eq('school_id', session.schoolId || '')
    .order('year_be', { ascending: false })

  if (error) throw new Error('โหลดปีการศึกษาไม่สำเร็จ กรุณาลองใหม่')
  const yearList = data || []
  const active = yearList.find(y => y.is_active) || yearList[0]
  let classrooms: { id: string; level: string; room: number }[] = []
  if (active) {
    const { data: cs, error: classroomError } = await db.from('classrooms')
      .select('id, level, room')
      .eq('school_id', session.schoolId || '')
      .eq('academic_year_id', active.id)
      .order('level')
      .order('room')
    if (classroomError) throw new Error('โหลดห้องเรียนไม่สำเร็จ กรุณาลองใหม่')
    const personalRooms=await personalHomeroomIds(session,active.id)
    classrooms = (cs || []).filter(room=>personalRooms===null||personalRooms.includes(room.id))
  }

  return {
    canEdit: CAN_EDIT.includes(session.role),
    years: yearList,
    activeYearId: active?.id || '',
    initialTerm: academicTermForDate(active, dailyAttendanceToday()) || 1,
    classrooms: classrooms.filter(room => !band || isSecondaryClassLevel(room.level) === (band === 'secondary')),
  }
}

export async function fetchEvaluationClassrooms(yearId: string, band?: AcademicBand) {
  const session = await requireSession()
  const db = createServerClient()
  const { data, error } = await db.from('classrooms')
    .select('id, level, room')
    .eq('school_id', session.schoolId || '')
    .eq('academic_year_id', yearId)
    .order('level')
    .order('room')

  if (error) throw new Error('โหลดห้องเรียนไม่สำเร็จ กรุณาลองใหม่')
  const personalRooms=await personalHomeroomIds(session,yearId)
  return (data || []).filter(room=>(personalRooms===null||personalRooms.includes(room.id)) && (!band || isSecondaryClassLevel(room.level) === (band === 'secondary')))
}

export async function fetchEvaluationData(kind: EvaluationKind, classroomId: string, academicYearId: string, term: 1 | 2) {
  const session = await requireSession()
  await assertPersonalHomeroom(session,classroomId,academicYearId)
  const db = createServerClient()
  const schoolId = await resolveClassroomSchoolId(classroomId)
  if (!schoolId || schoolId !== session.schoolId) throw new Error('ไม่มีสิทธิ์เข้าถึงห้องเรียนนี้')
  if (term !== 1 && term !== 2) throw new Error('ภาคเรียนไม่ถูกต้อง')

  let criteriaBand: EducationBand | undefined
  if (isBandedEvaluationKind(kind)) {
    const { data: classroom, error: classroomError } = await db.from('classrooms')
      .select('level, academic_year_id')
      .eq('id', classroomId)
      .maybeSingle()
    if (classroomError) throw new Error('โหลดเกณฑ์ช่วงชั้นไม่สำเร็จ กรุณาลองใหม่')
    if (!classroom || classroom.academic_year_id !== academicYearId) throw new Error('ปีการศึกษาไม่ตรงกับห้องเรียน')
    criteriaBand = educationBandFromClassroomLevel(classroom?.level || '')
  }

  const settingsResult = schoolId
    ? await fetchSettingsForSchool(schoolId, kind, criteriaBand)
    : {
      settings: (kind === 'character'
        ? characterDefaultSettingsForBand(criteriaBand || '4')
        : kind === 'reading'
          ? readingDefaultSettingsForBand(criteriaBand || '4')
          : EVALUATION_DEFAULT_SETTINGS[kind]) as EvaluationSetting[],
      error: 'ยังไม่ได้เลือกโรงเรียน',
    }
  const { data: students, error: studentError } = await db.from('students')
    .select('id, student_number, student_code, prefix, first_name, last_name, status')
    .eq('classroom_id', classroomId)
    .order('student_number')

  if (studentError) return { students: [], rows: [], settings: settingsResult.settings, error: 'โหลดรายชื่อนักเรียนไม่สำเร็จ กรุณาลองใหม่' }
  const studentIds = (students || []).map((student: { id: string }) => student.id)
  if (studentIds.length === 0) return { students: [], rows: [], settings: settingsResult.settings, error: settingsResult.error }

  if (kind === 'activities') {
    const { data: room, error: roomError } = await db.from('classrooms').select('level, academic_year_id').eq('id', classroomId).maybeSingle()
    if (roomError || room?.academic_year_id !== academicYearId) return { students: [], rows: [], settings: settingsResult.settings, error: 'ปีการศึกษาไม่ตรงกับห้องเรียน' }
    if (isSecondaryClassLevel(room.level)) {
      const { data, error } = await db.from('evaluation_custom_scores').select('student_id, term, field_key, value_text').eq('school_id', schoolId).eq('kind', 'activities').eq('academic_year_id', academicYearId).eq('term', term).in('student_id', studentIds)
      return { students: students || [], rows: secondaryActivityRows(data || [], settingsResult.settings), settings: settingsResult.settings, error: error?.message || settingsResult.error }
    }
  }
  const base = { academic_year_id: academicYearId }
  let table = 'character_traits'
  let query = db.from(table).select('*')

  if (kind === 'activities') {
    table = 'activities_evaluation'
    query = db.from(table).select('*')
      .eq('academic_year_id', academicYearId)
      .in('student_id', studentIds)
  } else if (kind === 'reading') {
    table = 'reading_evaluation'
    query = db.from(table).select('*')
      .eq('academic_year_id', academicYearId)
      .eq('term', term)
      .in('student_id', studentIds)
  } else if (kind === 'competency') {
    table = 'competency_evaluation'
    query = db.from(table).select('*')
      .eq('academic_year_id', academicYearId)
      .eq('term', term)
      .in('student_id', studentIds)
  } else {
    query = db.from(table).select('*')
      .eq('academic_year_id', base.academic_year_id)
      .eq('term', term)
      .in('student_id', studentIds)
  }

  const { data, error } = await query
  if (error) {
    return {
      students: students || [],
      rows: [],
      settings: settingsResult.settings,
      error: kind === 'competency' && (error.code === 'PGRST205' || error.message.includes('competency_evaluation'))
        ? 'ยังไม่ได้ติดตั้งตาราง competency_evaluation กรุณา apply migration 015_competency_evaluation.sql'
        : settingsResult.error || error.message,
    }
  }

  const activeKeys = new Set(activeScorableEvaluationSettings(settingsResult.settings, kind).map(setting => setting.field_key))
  const defaultKeys = new Set(evaluationStoredFieldKeys(kind))
  const customKeys = [...activeKeys].filter(key => !defaultKeys.has(key))
  if (customKeys.length === 0) {
    return { students: students || [], rows: data || [], settings: settingsResult.settings, error: settingsResult.error }
  }

  const customResult = await db.from('evaluation_custom_scores')
    .select('student_id, field_key, value_score, value_text')
    .eq('school_id', schoolId)
    .eq('kind', kind)
    .eq('academic_year_id', academicYearId)
    .eq('term', kind === 'activities' ? 0 : term)
    .in('student_id', studentIds)
    .in('field_key', customKeys)

  const rows = (data || []).map(row => ({ ...row }))
  const rowMap = new Map(rows.map(row => [String(row.student_id), row]))
  for (const studentId of studentIds) {
    if (!rowMap.has(studentId)) {
      const row = { student_id: studentId, academic_year_id: academicYearId, ...(kind === 'activities' ? {} : { term }) }
      rows.push(row)
      rowMap.set(studentId, row)
    }
  }
  for (const custom of (customResult.data || []) as CustomScoreRow[]) {
    const row = rowMap.get(custom.student_id)
    if (!row) continue
    row[custom.field_key] = custom.value_text ?? custom.value_score ?? null
  }

  return {
    students: students || [],
    rows,
    settings: settingsResult.settings,
    error: settingsResult.error || (customResult.error ? 'ยังไม่ได้ติดตั้งตาราง evaluation_custom_scores กรุณา apply migration 018_evaluation_custom_scores.sql' : null),
  }
}

export async function saveEvaluationRows(
  kind: EvaluationKind,
  classroomId: string,
  academicYearId: string,
  term: 1 | 2,
  rows: EvaluationRowInput[],
) {
  const session = await requireSession()
  if (!CAN_EDIT.includes(session.role)) return { error: 'ไม่มีสิทธิ์' }
  try{await assertPersonalHomeroom(session,classroomId,academicYearId)}catch(error){return {error:error instanceof Error?error.message:'ไม่มีสิทธิ์ห้องประจำชั้น'}}
  if (!rows.length) return { error: 'ไม่มีข้อมูล' }
  if (new Set(rows.map(row => row.student_id)).size !== rows.length) return { error: 'มีรายชื่อนักเรียนซ้ำ กรุณาตรวจสอบก่อนบันทึก', count: 0 }

  const db = createServerClient()
  const schoolId = await resolveClassroomSchoolId(classroomId)
  if (schoolId!==session.schoolId) return {error:'ไม่มีสิทธิ์บันทึกข้อมูลห้องเรียนนี้',count:0}
  const {data:roomScope,error:roomError}=await db.from('classrooms').select('academic_year_id, level').eq('id',classroomId).maybeSingle()
  if (roomError||roomScope?.academic_year_id!==academicYearId) return {error:'ปีการศึกษาไม่ตรงกับห้องเรียน',count:0}
  const {data:roster,error:rosterError}=await db.from('students').select('id').eq('classroom_id',classroomId).in('id',rows.map(row=>row.student_id))
  if (rosterError||new Set((roster||[]).map(row=>row.id)).size!==new Set(rows.map(row=>row.student_id)).size) return {error:'พบนักเรียนที่ไม่ได้อยู่ในห้องนี้',count:0}

  let criteriaBand: EducationBand | undefined
  if (isBandedEvaluationKind(kind)) {
    const { data: classroom, error } = await db.from('classrooms').select('level')
      .eq('id', classroomId).maybeSingle()
    if (error || !classroom) return { error: 'ตรวจระดับชั้นของห้องเรียนไม่สำเร็จ กรุณาลองใหม่', count: 0 }
    criteriaBand = educationBandFromClassroomLevel(classroom.level)
  }
  const settingsResult = await fetchSettingsForSchool(schoolId, kind, criteriaBand)
  if (settingsResult.error) return { error: settingsResult.error, count: 0 }
  const activeSettings = activeScorableEvaluationSettings(settingsResult.settings, kind)
  const activeScoreSettings = activeSettings.filter(setting => setting.score_type === 'score_0_3')
  const maxScore = activeScoreSettings.reduce((sum, setting) => sum + Number(setting.max_score || 0), 0)
  const defaultKeys = evaluationStoredFieldKeys(kind)
  const defaultKeySet = new Set(defaultKeys)
  const customSettings = activeSettings.filter(setting => !defaultKeySet.has(setting.field_key))

  if (kind === 'activities' && isSecondaryClassLevel(roomScope.level)) {
    if (term !== 1 && term !== 2) return { error: 'ภาคเรียนไม่ถูกต้อง', count: 0 }
    const fields = activeSettings.filter(setting => setting.score_type === 'pass_fail')
    if (!fields.length) return { error: 'ยังไม่มีรายการกิจกรรมที่เปิดใช้', count: 0 }
    if (rows.some(row => fields.some(field => row.values[field.field_key] && !['ผ่าน', 'ไม่ผ่าน'].includes(String(row.values[field.field_key]))))) return { error: 'ผลกิจกรรมต้องเป็น ผ่าน หรือ ไม่ผ่าน', count: 0 }
    const values = rows.flatMap(row => fields.map(field => ({ school_id: schoolId, kind, student_id: row.student_id, academic_year_id: academicYearId, term, field_key: field.field_key, value_score: null, value_text: row.values[field.field_key] || null, updated_at: new Date().toISOString() })))
    const { error } = await db.from('evaluation_custom_scores').upsert(values, { onConflict: 'school_id,kind,student_id,academic_year_id,term,field_key' })
    if (error) return { error: error.message, count: 0 }
    await logActivity({ actor: session, schoolId, action: 'upsert', module: 'evaluation', targetType: 'classroom', targetId: classroomId, description: `บันทึกกิจกรรมมัธยม ภาคเรียน ${term} จำนวน ${rows.length} คน`, metadata: { kind, classroomId, academicYearId, term, count: rows.length } })
    return { error: null, count: rows.length }
  }
  let table = 'character_traits'
  let payload: Record<string, unknown>[] = []

  if (kind === 'activities') {
    table = 'activities_evaluation'
    payload = rows.map(row => {
      const values = row.values
      const results = activeSettings
        .filter(setting => setting.score_type === 'pass_fail')
        .map(setting => setting.field_key)
        .map(key => values[key])
        .filter(Boolean)
      const overall = results.length === 0
        ? null
        : results.every(value => value === 'ผ่าน') ? 'ผ่าน' : 'ไม่ผ่าน'

      return {
        student_id: row.student_id,
        academic_year_id: academicYearId,
        ...Object.fromEntries(defaultKeys.map(key => [key, values[key] || null])),
        overall_result: overall,
      }
    })
  } else if (kind === 'reading') {
    table = 'reading_evaluation'
    payload = rows.map(row => {
      const total = activeScoreSettings.reduce((sum, setting) => sum + Number(row.values[setting.field_key] || 0), 0)
      return {
        student_id: row.student_id,
        academic_year_id: academicYearId,
        term,
        evaluation_level: null,
        ...Object.fromEntries(defaultKeys.map(key => [key, row.values[key] ?? 0])),
        total_score: total,
        result_level: resultLevel(total, maxScore),
      }
    })
  } else if (kind === 'competency') {
    table = 'competency_evaluation'
    payload = rows.map(row => {
      const total = activeScoreSettings.reduce((sum, setting) => sum + Number(row.values[setting.field_key] || 0), 0)
      return {
        student_id: row.student_id,
        academic_year_id: academicYearId,
        term,
        ...Object.fromEntries(defaultKeys.map(key => [key, row.values[key] ?? 0])),
        total_score: total,
        result_level: resultLevel(total, maxScore),
      }
    })
  } else {
    payload = rows.map(row => {
      const total = activeScoreSettings.reduce((sum, setting) => sum + Number(row.values[setting.field_key] || 0), 0)
      return {
        student_id: row.student_id,
        academic_year_id: academicYearId,
        term,
        ...Object.fromEntries(defaultKeys.map(key => [key, row.values[key] ?? 0])),
        total_score: total,
        percentage: Math.round((maxScore > 0 ? total / maxScore : 0) * 10000) / 100,
        result_level: resultLevel(total, maxScore),
      }
    })
  }

  const { error } = await db.from(table).upsert(payload, { onConflict: kind === 'activities' ? 'student_id,academic_year_id' : 'student_id,academic_year_id,term' })
  if (error) {
    return {
      error: kind === 'competency' && (error.code === 'PGRST205' || error.message.includes('competency_evaluation'))
        ? 'ยังไม่ได้ติดตั้งตาราง competency_evaluation กรุณา apply migration 015_competency_evaluation.sql'
        : error.message,
      count: 0,
    }
  }

  if (customSettings.length > 0) {
    const customRows = rows.flatMap(row => customSettings.map(setting => {
      const value = row.values[setting.field_key]
      return {
        school_id: schoolId,
        kind,
        student_id: row.student_id,
        academic_year_id: academicYearId,
        term: kind === 'activities' ? 0 : term,
        field_key: setting.field_key,
        value_score: setting.score_type === 'score_0_3' ? Number(value || 0) : null,
        value_text: setting.score_type === 'pass_fail' ? String(value || '') || null : null,
        updated_at: new Date().toISOString(),
      }
    }))
    const { error: customError } = await db.from('evaluation_custom_scores')
      .upsert(customRows, { onConflict: 'school_id,kind,student_id,academic_year_id,term,field_key' })
    if (customError) {
      return {
        error: `บันทึกค่าประเมินหลักแล้ว แต่รายละเอียดเพิ่มเติมยังไม่ครบ กรุณาบันทึกซ้ำ (${customError.message.includes('evaluation_custom_scores')
          ? 'ยังไม่ได้ติดตั้งตาราง evaluation_custom_scores กรุณา apply migration 018_evaluation_custom_scores.sql'
          : customError.message})`,
        count: 0,
        partial: true,
      }
    }
  }

  {
    await logActivity({
      actor: session,
      schoolId,
      action: 'upsert',
      module: `evaluation_${kind}`,
      targetType: 'classroom',
      targetId: classroomId,
      description: `บันทึกการประเมิน ${kind} จำนวน ${payload.length} คน`,
      metadata: { kind, classroomId, academicYearId, term, count: payload.length },
    })
  }

  return { error: null, count: payload.length }
}
