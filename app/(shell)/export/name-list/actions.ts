'use server'

import { createServerClient } from '@/lib/supabase'
import { getSession } from '@/lib/session'
import { fetchReportInit } from '@/app/(shell)/reports/actions'

export async function fetchNameListExportInit() {
  const [teaching,homeroom]=await Promise.all([fetchReportInit(),fetchReportInit('pp5-class')])
  return {...teaching,classrooms:[...new Map([...teaching.classrooms,...homeroom.classrooms].map(room=>[room.id,room])).values()]}
}

export async function fetchNameListStudents(classroomId: string) {
  const session = await getSession()
  if (!session?.schoolId) throw new Error('ไม่มีสิทธิ์')

  const db = createServerClient()
  const { data: classroom } = await db
    .from('classrooms')
    .select('id, level, room, school_id, academic_year_id')
    .eq('id', classroomId)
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
