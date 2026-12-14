import { classBand } from './teacher-order'

export const ACADEMIC_BANDS = [
  { id: 'kindergarten', field: 'academic_kindergarten_id', label: 'วิชาการช่วงชั้น อนุบาล' },
  { id: 'primary-lower', field: 'academic_primary_lower_id', label: 'วิชาการช่วงชั้น ป.1-3' },
  { id: 'primary-upper', field: 'academic_primary_upper_id', label: 'วิชาการช่วงชั้น ป.4-6' },
  { id: 'secondary-lower', field: 'academic_secondary_lower_id', label: 'วิชาการช่วงชั้น ม.1-3' },
] as const

export type AcademicBandFields = Partial<Record<typeof ACADEMIC_BANDS[number]['field'], string | null>>
export type BandSigner = { band: string; name: string; signatureUrl: string | null }

export function roomBands(entries: { room_label: string | null }[]) {
  return new Set(entries.map(entry => classBand(entry.room_label)?.id))
}
