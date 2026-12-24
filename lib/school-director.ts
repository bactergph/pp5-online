import { ensureThaiNamePrefixJoined } from '@/lib/roles'

export type SchoolDirectorInfo = {
  name?: string | null
  director_name?: string | null
  vice_director_name?: string | null
  academic_head_name?: string | null
  acting_director?: string | null
  acting_director_position?: string | null
}

function cleanSchoolName(name: string | null | undefined, fallback = '-') {
  const raw = name?.trim() || ''
  if (!raw) return fallback
  return raw.replace(/^โรงเรียน\s*/, '') || fallback
}

export function directorDisplayName(
  school: SchoolDirectorInfo | null | undefined,
  fallback = '-',
) {
  const raw = school?.acting_director?.trim() || school?.director_name?.trim() || ''
  return ensureThaiNamePrefixJoined(raw) || fallback
}

export function directorActingPositionLine(
  school: SchoolDirectorInfo | null | undefined,
): string | null {
  if (!school?.acting_director?.trim()) return null
  const position = school.acting_director_position?.trim() || 'ครู'
  if (position.includes('รองผู้อำนวยการ')) {
    return `${position} ปฏิบัติหน้าที่รักษาราชการแทน`
  }
  return `${position} รักษาการในตำแหน่ง`
}

export function directorSchoolLine(
  school: SchoolDirectorInfo | null | undefined,
  nameFallback = '-',
) {
  return `ผู้อำนวยการโรงเรียน${cleanSchoolName(school?.name, nameFallback)}`
}

export function viceDirectorDisplayName(
  school: SchoolDirectorInfo | null | undefined,
  fallback = '-',
) {
  const raw = school?.vice_director_name?.trim() || school?.academic_head_name?.trim() || ''
  return ensureThaiNamePrefixJoined(raw) || fallback
}

export function viceDirectorPositionLine(
  school: SchoolDirectorInfo | null | undefined,
  nameFallback = '-',
) {
  if (school?.vice_director_name?.trim()) {
    return `รองผู้อำนวยการโรงเรียน${cleanSchoolName(school?.name, nameFallback)}`
  }
  return 'หัวหน้างานวิชาการ'
}
