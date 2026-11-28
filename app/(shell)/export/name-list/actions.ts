'use server'

import { createServerClient } from '@/lib/supabase'
import { getSession } from '@/lib/session'
import {SCHEDULE_VIEW_ROLES} from '@/lib/schedules'

async function requireNameListSession(){
  const session=await getSession()
  if(!session?.schoolId||session.mustChangePassword||!SCHEDULE_VIEW_ROLES.includes(session.role as typeof SCHEDULE_VIEW_ROLES[number]))throw Error('ไม่มีสิทธิ์พิมพ์รายชื่อนักเรียน')
  return {...session,schoolId:session.schoolId}
}

export async function fetchNameListExportInit() {
  const session=await requireNameListSession(),db=createServerClient()
  const [years,classrooms]=await Promise.all([
    db.from('academic_years').select('id,year_be,is_active').eq('school_id',session.schoolId).order('year_be',{ascending:false}),
    db.from('classrooms').select('id,level,room,academic_year_id').eq('school_id',session.schoolId).order('level').order('room').order('id'),
  ])
  if(years.error||classrooms.error)throw Error('โหลดปีการศึกษาหรือห้องเรียนไม่สำเร็จ กรุณาลองใหม่')
  return {years:years.data||[],classrooms:classrooms.data||[]}
}

export async function fetchNameListStudents(classroomId: string) {
  const session = await requireNameListSession()

  const db = createServerClient()
  const { data: classroom } = await db
    .from('classrooms')
    .select('id, level, room, school_id, academic_year_id')
    .eq('id', classroomId)
    .eq('school_id',session.schoolId)
    .maybeSingle()

  if (!classroom || classroom.school_id !== session.schoolId) {
    throw new Error('ไม่พบห้องเรียน')
  }

  const [yearResult,schoolResult,studentResult] = await Promise.all([
    db.from('academic_years').select('year_be').eq('id', classroom.academic_year_id).maybeSingle(),
    db.from('schools').select('name').eq('id', session.schoolId).maybeSingle(),
    db.from('students')
      .select('student_number, student_code, prefix, first_name, last_name, gender, status')
      .eq('classroom_id', classroomId)
      .order('student_number'),
  ])

  for (const result of [yearResult, schoolResult, studentResult]) {
    if (result.error) throw Error('โหลดข้อมูลรายชื่อนักเรียนไม่สำเร็จ กรุณาลองใหม่')
  }
  const year = yearResult.data, school = schoolResult.data, students = studentResult.data
  return {
    schoolName: school?.name || 'โรงเรียน',
    yearBe: year?.year_be || 0,
    classroomLabel: `${classroom.level}/${classroom.room}`,
    students: students || [],
  }
}
