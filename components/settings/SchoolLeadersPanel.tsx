'use client'

import Link from 'next/link'
import StaffPicker, { type StaffOption } from '@/components/StaffPicker'
import { SUBJECT_GROUPS } from '@/lib/subject-groups'
import { ACADEMIC_BANDS, type AcademicBandFields } from '@/lib/academic-bands'

export type LeaderSlot = { name: string; userId: string | null }

type Props = {
  bandLeads: AcademicBandFields
  onBandLeadChange: (field: keyof AcademicBandFields, id: string | null) => void
  staff: StaffOption[]
  directorUserId: string | null
  directorName: string
  onDirectorChange: (userId: string | null, name: string) => void
  onDirectorManual: (name: string) => void
  viceDirectorUserId: string | null
  viceDirectorName: string
  onViceDirectorChange: (userId: string | null, name: string) => void
  onViceDirectorManual: (name: string) => void
  isViceDirectorActing: boolean
  actingToggleBusy: boolean
  onToggleViceAsActing: () => void
  actingDirectorUserId: string | null
  actingDirector: string
  onActingDirectorChange: (userId: string | null, name: string) => void
  onActingDirectorManual: (name: string) => void
  actingDirectorPosition: string
  onActingDirectorPositionChange: (value: string) => void
  academicHeadUserId: string | null
  academicHeadName: string
  onAcademicHeadChange: (userId: string | null, name: string) => void
  onAcademicHeadManual: (name: string) => void
  measurementHeadUserId: string | null
  measurementHeadName: string
  onMeasurementHeadChange: (userId: string | null, name: string) => void
  onMeasurementHeadManual: (name: string) => void
  subjectGroupHeads: Record<string, LeaderSlot>
  onSubjectGroupHeadChange: (group: string, slot: LeaderSlot) => void
  /** แสดงปุ่มบันทึกในแถบสรุป (หน้า settings ปกติ) */
  showSaveCta?: boolean
  saving?: boolean
  onSaveClick?: () => void
}

type SlotKind = 'empty' | 'linked' | 'manual'

function slotKind(userId: string | null | undefined, name: string | null | undefined): SlotKind {
  if (userId) return 'linked'
  if ((name || '').trim()) return 'manual'
  return 'empty'
}

function SlotBadge({ kind }: { kind: SlotKind }) {
  if (kind === 'linked') return <span className="leaders-slot-badge is-linked">พร้อมลงนาม</span>
  if (kind === 'manual') return <span className="leaders-slot-badge is-manual">มีชื่ออย่างเดียว</span>
  return <span className="leaders-slot-badge is-empty">ยังไม่กำหนด</span>
}

function countSlots(slots: Array<{ userId: string | null; name: string }>) {
  let filled = 0
  let linked = 0
  let manual = 0
  for (const s of slots) {
    const kind = slotKind(s.userId, s.name)
    if (kind === 'empty') continue
    filled += 1
    if (kind === 'linked') linked += 1
    else manual += 1
  }
  return { filled, linked, manual, total: slots.length }
}

export default function SchoolLeadersPanel({
  bandLeads,
  onBandLeadChange,
  staff,
  directorUserId,
  directorName,
  onDirectorChange,
  onDirectorManual,
  viceDirectorUserId,
  viceDirectorName,
  onViceDirectorChange,
  onViceDirectorManual,
  isViceDirectorActing,
  actingToggleBusy,
  onToggleViceAsActing,
  actingDirectorUserId,
  actingDirector,
  onActingDirectorChange,
  onActingDirectorManual,
  actingDirectorPosition,
  onActingDirectorPositionChange,
  academicHeadUserId,
  academicHeadName,
  onAcademicHeadChange,
  onAcademicHeadManual,
  measurementHeadUserId,
  measurementHeadName,
  onMeasurementHeadChange,
  onMeasurementHeadManual,
  subjectGroupHeads,
  onSubjectGroupHeadChange,
  showSaveCta = false,
  saving = false,
  onSaveClick,
}: Props) {
  const bands = ACADEMIC_BANDS.filter(({ field }) => field in bandLeads)
  const tracked = [
    ...bands.map(({ field }) => ({ userId: bandLeads[field] || null, name: '' })),
    { userId: directorUserId, name: directorName },
    { userId: academicHeadUserId, name: academicHeadName },
    { userId: measurementHeadUserId, name: measurementHeadName },
    ...SUBJECT_GROUPS.map(group => ({
      userId: subjectGroupHeads[group]?.userId ?? null,
      name: subjectGroupHeads[group]?.name || '',
    })),
  ]
  const stats = countSlots(tracked)
  const noStaff = staff.length === 0

  return (
    <div className="school-leaders-panel">
      <div className="leaders-status-bar">
        <div className="leaders-status-bar__main">
          <p className="leaders-status-bar__desc">
            กำหนดแล้ว {stats.filled}/{stats.total} ตำแหน่ง · เชื่อมกับบุคลากร {stats.linked} · มีชื่ออย่างเดียว {stats.manual} · ยังไม่กำหนด {stats.total - stats.filled}
          </p>
        </div>
        {showSaveCta && onSaveClick && (
          <button
            type="button"
            className="btn btn-primary leaders-status-bar__save"
            disabled={saving}
            onClick={onSaveClick}
          >
            {saving ? 'กำลังบันทึก...' : 'บันทึกผู้บริหาร'}
          </button>
        )}
      </div>

      {noStaff && (
        <div className="leaders-empty-staff" role="status">
          <div>
            <strong>ยังไม่มีบุคลากรในระบบ</strong>
            <p>เพิ่มบัญชีครู/บุคลากรก่อน แล้วค่อยเลือกเป็นหัวหน้า — หรือพิมพ์ชื่อเองชั่วคราวได้</p>
          </div>
          <Link href="/settings/users" className="btn btn-secondary">ไปข้อมูลบุคลากร</Link>
        </div>
      )}

      <div className="school-leaders-sections">
        <section className="school-leaders-block school-leaders-block--exec">
          <div className="school-leaders-block__head">
            <div>
              <h3>ผู้บริหาร</h3>
              <p>ผู้อำนวยการ รองผู้อำนวยการ และผู้รักษาการ</p>
            </div>
          </div>
          <div className="leaders-rows">
            <div className="leaders-row">
              <div className="leaders-row__label">
                <span>ผู้อำนวยการ</span>
                <SlotBadge kind={slotKind(directorUserId, directorName)} />
              </div>
              <StaffPicker
                staff={staff}
                value={directorUserId}
                manualValue={directorName}
                allowManual
                onManualChange={onDirectorManual}
                onChange={onDirectorChange}
              />
            </div>

            <div className="leaders-row">
              <div className="leaders-row__label">
                <span>รองผู้อำนวยการ</span>
                <SlotBadge kind={slotKind(viceDirectorUserId, viceDirectorName)} />
              </div>
              <div className="leaders-row__field">
                <StaffPicker
                  staff={staff}
                  value={viceDirectorUserId}
                  manualValue={viceDirectorName}
                  allowManual
                  onManualChange={onViceDirectorManual}
                  onChange={onViceDirectorChange}
                />
                <div className="school-leaders-vice__actions">
                  <button
                    type="button"
                    className={isViceDirectorActing ? 'btn btn-primary' : 'btn btn-secondary'}
                    onClick={onToggleViceAsActing}
                    disabled={actingToggleBusy}
                    aria-pressed={isViceDirectorActing}
                  >
                    {actingToggleBusy
                      ? 'กำลังบันทึก...'
                      : isViceDirectorActing
                        ? 'ยกเลิกรักษาการ'
                        : 'ตั้งเป็นรักษาการ ผอ.'}
                  </button>
                  {isViceDirectorActing && (
                    <span className="badge badge-success">ใช้รอง ผอ. ลงนามแทน</span>
                  )}
                </div>
              </div>
            </div>

            <div className="leaders-row">
              <div className="leaders-row__label">
                <span>ผู้รักษาการ</span>
                <SlotBadge kind={slotKind(actingDirectorUserId, actingDirector)} />
              </div>
              <div className="leaders-row__field">
                <StaffPicker
                  staff={staff}
                  value={actingDirectorUserId}
                  manualValue={actingDirector}
                  allowManual
                  onManualChange={onActingDirectorManual}
                  onChange={onActingDirectorChange}
                />
                <label className="form-label" htmlFor="acting-director-position">ตำแหน่งผู้รักษาการ</label>
                <input
                  id="acting-director-position"
                  name="acting_director_position"
                  value={actingDirectorPosition}
                  onChange={e => onActingDirectorPositionChange(e.target.value)}
                  className="form-input"
                  placeholder="เช่น ครู, ครูชำนาญการ, รองผู้อำนวยการ"
                />
              </div>
            </div>
          </div>
        </section>

        <section className="school-leaders-block school-leaders-block--academic">
          <div className="school-leaders-block__head">
            <div>
              <h3>ฝ่ายวิชาการ / วัดผล</h3>
              <p>ชื่อในรายงานสรุปและเอกสารฝ่ายวิชาการ</p>
            </div>
          </div>
          <div className="leaders-rows">
            <div className="leaders-row">
              <div className="leaders-row__label">
                <span>หัวหน้าฝ่ายวิชาการ</span>
                <SlotBadge kind={slotKind(academicHeadUserId, academicHeadName)} />
              </div>
              <StaffPicker
                staff={staff}
                value={academicHeadUserId}
                manualValue={academicHeadName}
                allowManual
                onManualChange={onAcademicHeadManual}
                onChange={onAcademicHeadChange}
              />
            </div>
            <div className="leaders-row">
              <div className="leaders-row__label">
                <span>หัวหน้างานวัดผล</span>
                <SlotBadge kind={slotKind(measurementHeadUserId, measurementHeadName)} />
              </div>
              <StaffPicker
                staff={staff}
                value={measurementHeadUserId}
                manualValue={measurementHeadName}
                allowManual
                onManualChange={onMeasurementHeadManual}
                onChange={onMeasurementHeadChange}
              />
            </div>
          </div>
        </section>

        <section className="school-leaders-block school-leaders-block--academic">
          <div className="school-leaders-block__head">
            <div>
              <h3>วิชาการช่วงชั้น</h3>
              <p>{bands.length ? 'เลือกผู้จัดสอนแทนตามช่วงชั้น หากยังไม่มีภาพลายเซ็น ระบบจะพิมพ์ชื่อและเว้นที่ให้เซ็นใน PDF' : 'รออัปเดตฐานข้อมูลโรงเรียน ระหว่างนี้พิมพ์ใบสอนแทนด้วยผู้ลงนามเดิมได้'}</p>
            </div>
          </div>
          <div className="leaders-rows">
            {bands.map(({ field, label }) => (
              <div key={field} className="leaders-row">
                <div className="leaders-row__label"><span>{label}</span></div>
                <StaffPicker staff={staff} value={bandLeads[field] || null}
                  placeholder="เลือกผู้รับผิดชอบ" onChange={id => onBandLeadChange(field, id)} />
              </div>
            ))}
          </div>
        </section>

        <section className="school-leaders-block school-leaders-block--groups">
          <div className="school-leaders-block__head">
            <div>
              <h3>หัวหน้ากลุ่มสาระการเรียนรู้</h3>
              <p>ใช้ลงนามหน้าปก ปพ.5 รายวิชา — เลือกจากระบบเพื่อลงนามได้</p>
            </div>
          </div>
          <div className="leaders-rows">
            {SUBJECT_GROUPS.map(group => {
              const slot = subjectGroupHeads[group] || { name: '', userId: null }
              const kind = slotKind(slot.userId, slot.name)
              return (
                <div key={group} className="leaders-row leaders-row--subject">
                  <div className="leaders-row__label">
                    <span>{group}</span>
                    <SlotBadge kind={kind} />
                  </div>
                  <StaffPicker
                    staff={staff}
                    value={slot.userId}
                    manualValue={slot.name}
                    allowManual
                    placeholder="ค้นหาชื่อบุคลากร..."
                    onManualChange={name => onSubjectGroupHeadChange(group, { name, userId: null })}
                    onChange={(userId, name) => onSubjectGroupHeadChange(group, { name, userId })}
                  />
                </div>
              )
            })}
          </div>
        </section>
      </div>
    </div>
  )
}
