// Domain logic, types, parsers, and ledger calculations for School Projects module.

export const PROJECT_DEPARTMENT_GROUPS = [
  'บริหารวิชาการ',
  'บริหารทั่วไป',
  'บริหารงบประมาณ',
  'บริหารงานบุคคล',
] as const

export type ProjectDepartmentGroup = (typeof PROJECT_DEPARTMENT_GROUPS)[number]

export const PROJECT_STATUSES = [
  'ร่าง',
  'รออนุมัติ',
  'อนุมัติ',
  'เสร็จสิ้น',
  'ยกเลิก',
] as const

export type ProjectStatus = (typeof PROJECT_STATUSES)[number]

export type ProjectSettings = {
  school_id: string
  fiscal_year: string
  planning_head: string
  finance_name: string
  purchasing_name: string
  head_academic: string
  head_general: string
  head_budget: string
  head_personnel: string
  price_estimator_1: string
  price_estimator_2: string
}

export type SchoolProjectSchoolInfo = {
  id: string
  name: string
  address: string
  director_name: string
  logo_url: string | null
}

export type SchoolProject = {
  id: string
  school_id: string
  fiscal_year: string
  name: string
  department_group: ProjectDepartmentGroup
  budget: number
  status: ProjectStatus
  handler_user_id: string | null
  handler_name: string
  planned_date: string | null
  created_by: string | null
  created_at: string
  updated_at: string
}

export type SchoolProjectItem = {
  id: string
  school_id: string
  project_id: string
  name: string
  qty: number | null
  unit: string
  unit_price: number | null
  total_amount: number
  order_number: number
}

export type ProjectApprovalItemSnapshot = {
  item_id: string | null
  name: string
  qty: number | null
  unit: string
  unit_price: number | null
  total_amount: number
}

export type SchoolProjectApproval = {
  id: string
  school_id: string
  project_id: string
  wave: number
  approval_date: string
  total_amount: number
  items_snapshot: ProjectApprovalItemSnapshot[]
  with_plan: boolean
  plan_detail: string
  estimator_1: string
  estimator_2: string
  handler_name: string
  request_id: string | null
  created_by: string | null
  created_at: string
}

export type SchoolProjectTransaction = {
  id: string
  school_id: string
  project_id: string
  approval_id: string
  item_id: string | null
  wave: number
  tx_date: string
  item_name: string
  qty: number | null
  unit: string
  unit_price: number | null
  total_amount: number
  created_at: string
}

export type ProjectStaffOption = {
  id: string
  full_name: string
  role: string
  position: string | null
}

export type ProjectItemBalance = SchoolProjectItem & {
  disbursed_qty: number
  remaining_qty: number | null
  disbursed_amount: number
  remaining_amount: number
  is_lump_sum: boolean
}

export type ProjectSummary = {
  project_id: string
  budget: number
  spent: number
  remaining: number
  progress_pct: number
  item_count: number
  approval_count: number
  items: ProjectItemBalance[]
}

export const DEFAULT_PROJECT_SETTINGS: Omit<ProjectSettings, 'school_id'> = {
  fiscal_year: '2569',
  planning_head: '',
  finance_name: '',
  purchasing_name: '',
  head_academic: '',
  head_general: '',
  head_budget: '',
  head_personnel: '',
  price_estimator_1: '',
  price_estimator_2: '',
}

export function isProjectDepartmentGroup(value: unknown): value is ProjectDepartmentGroup {
  return typeof value === 'string' && (PROJECT_DEPARTMENT_GROUPS as readonly string[]).includes(value)
}

export function isProjectStatus(value: unknown): value is ProjectStatus {
  return typeof value === 'string' && (PROJECT_STATUSES as readonly string[]).includes(value)
}

export function canManageAllProjects(role: string): boolean {
  return ['district', 'admin', 'principal', 'deputy_principal', 'academic_head'].includes(role)
}

export function canAccessProject(
  actor: { userId: string; role: string; fullName?: string | null },
  project: Pick<SchoolProject, 'handler_user_id' | 'handler_name' | 'created_by'>,
): boolean {
  if (canManageAllProjects(actor.role)) return true
  if (project.handler_user_id && project.handler_user_id === actor.userId) return true
  if (project.created_by && project.created_by === actor.userId) return true
  const actorName = (actor.fullName || '').trim()
  if (actorName && project.handler_name.trim() === actorName) return true
  return false
}

export function departmentHeadForGroup(
  settings: Pick<ProjectSettings, 'head_academic' | 'head_general' | 'head_budget' | 'head_personnel'>,
  group: ProjectDepartmentGroup,
): string {
  switch (group) {
    case 'บริหารวิชาการ':
      return settings.head_academic
    case 'บริหารทั่วไป':
      return settings.head_general
    case 'บริหารงบประมาณ':
      return settings.head_budget
    case 'บริหารงานบุคคล':
      return settings.head_personnel
  }
}

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function parseNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const cleaned = typeof value === 'string' ? value.replace(/,/g, '').trim() : value
  if (cleaned === '') return null
  const num = Number(cleaned)
  if (!Number.isFinite(num)) return null
  return num
}

export function computeLineAmount(input: {
  qty?: number | string | null
  unitPrice?: number | string | null
  totalAmount?: number | string | null
}): { qty: number | null; unitPrice: number | null; totalAmount: number } {
  const qty = parseNullableNumber(input.qty)
  const unitPrice = parseNullableNumber(input.unitPrice)
  const explicitTotal = parseNullableNumber(input.totalAmount)

  if (qty !== null && qty < 0) throw new Error('จำนวนวัสดุต้องไม่ติดลบ')
  if (unitPrice !== null && unitPrice < 0) throw new Error('ราคาต่อหน่วยต้องไม่ติดลบ')
  if (explicitTotal !== null && explicitTotal < 0) throw new Error('จำนวนเงินรวมต้องไม่ติดลบ')

  // Explicit 0 or lump-sum amount when qty/unitPrice are absent or 0
  if (qty !== null && qty > 0 && unitPrice !== null && unitPrice >= 0) {
    const computed = roundCurrency(qty * unitPrice)
    const total = explicitTotal !== null && explicitTotal >= 0 && Math.abs(explicitTotal - computed) > 0.01
      ? roundCurrency(explicitTotal)
      : computed
    return { qty: roundCurrency(qty), unitPrice: roundCurrency(unitPrice), totalAmount: total }
  }

  if (explicitTotal !== null) {
    return {
      qty: qty !== null && qty > 0 ? roundCurrency(qty) : null,
      unitPrice: unitPrice !== null && unitPrice > 0 ? roundCurrency(unitPrice) : null,
      totalAmount: roundCurrency(explicitTotal),
    }
  }

  return {
    qty: qty !== null && qty > 0 ? roundCurrency(qty) : null,
    unitPrice: unitPrice !== null && unitPrice > 0 ? roundCurrency(unitPrice) : null,
    totalAmount: 0,
  }
}

export type ParsedClipboardItem = {
  name: string
  qty: number | null
  unit: string
  unit_price: number | null
  total_amount: number
}

const CLIPBOARD_HEADER_PATTERNS = [
  /^รายการ$/i,
  /^ชื่อ(วัสดุ|รายการ|สินค้า)$/i,
  /^ลำดับ$/i,
  /^ที่$/i,
  /^item$/i,
]

export function parseProjectItemsFromClipboard(rawText: string): ParsedClipboardItem[] {
  const lines = rawText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)

  const results: ParsedClipboardItem[] = []

  for (const line of lines) {
    const cols = line.includes('\t')
      ? line.split('\t').map(c => c.trim())
      : line.split(',').map(c => c.trim())

    if (!cols.length || !cols[0]) continue

    // Skip optional leading index column (e.g. "1 \t กระดาษ A4 \t 10 \t รีม \t 120 \t 1200")
    let offset = 0
    if (cols.length >= 3 && /^\d+\.?$/.test(cols[0]) && cols[1] && !/^\d+(\.\d+)?$/.test(cols[1])) {
      offset = 1
    }

    const name = cols[offset] || ''
    if (!name || CLIPBOARD_HEADER_PATTERNS.some(rx => rx.test(name))) continue

    const rest = cols.slice(offset + 1)

    // Case A: [name, totalAmount] (2 columns -> lump sum)
    if (rest.length === 1) {
      const amount = parseNullableNumber(rest[0])
      if (amount !== null && amount >= 0) {
        results.push({ name, qty: null, unit: 'เหมาจ่าย', unit_price: null, total_amount: roundCurrency(amount) })
      } else {
        results.push({ name, qty: null, unit: '', unit_price: null, total_amount: 0 })
      }
      continue
    }

    // Case B: [name, qty, unit, unitPrice, totalAmount?]
    const qty = parseNullableNumber(rest[0])
    const unit = rest[1] || ''
    const unitPrice = parseNullableNumber(rest[2])
    const explicitTotal = parseNullableNumber(rest[3])

    try {
      const calc = computeLineAmount({
        qty,
        unitPrice,
        totalAmount: explicitTotal,
      })
      results.push({
        name,
        qty: calc.qty,
        unit,
        unit_price: calc.unitPrice,
        total_amount: calc.totalAmount,
      })
    } catch {
      // Skip malformed negative lines rather than aborting the whole paste
      continue
    }
  }

  return results
}

export function computeProjectSummary(
  project: Pick<SchoolProject, 'id' | 'budget'>,
  items: SchoolProjectItem[],
  transactions: SchoolProjectTransaction[],
  approvalCount = 0,
): ProjectSummary {
  const projectTx = transactions.filter(tx => tx.project_id === project.id)
  const spent = roundCurrency(projectTx.reduce((sum, tx) => sum + Number(tx.total_amount || 0), 0))
  const budget = roundCurrency(Number(project.budget || 0))
  const remaining = roundCurrency(budget - spent)
  const progress_pct = budget > 0 ? Math.min(100, Math.max(0, Math.round((spent / budget) * 1000) / 10)) : 0

  const txByItem = new Map<string, { qty: number; amount: number }>()
  for (const tx of projectTx) {
    if (!tx.item_id) continue
    const prev = txByItem.get(tx.item_id) || { qty: 0, amount: 0 }
    prev.qty = roundCurrency(prev.qty + Number(tx.qty || 0))
    prev.amount = roundCurrency(prev.amount + Number(tx.total_amount || 0))
    txByItem.set(tx.item_id, prev)
  }

  const itemBalances: ProjectItemBalance[] = items
    .filter(item => item.project_id === project.id)
    .sort((a, b) => a.order_number - b.order_number || a.name.localeCompare(b.name, 'th'))
    .map(item => {
      const used = txByItem.get(item.id) || { qty: 0, amount: 0 }
      const isLumpSum = item.qty === null || item.qty <= 0
      const remainingQty = isLumpSum ? null : roundCurrency(Math.max(0, Number(item.qty) - used.qty))
      const remainingAmount = roundCurrency(Math.max(0, Number(item.total_amount) - used.amount))
      return {
        ...item,
        disbursed_qty: used.qty,
        remaining_qty: remainingQty,
        disbursed_amount: used.amount,
        remaining_amount: remainingAmount,
        is_lump_sum: isLumpSum,
      }
    })

  return {
    project_id: project.id,
    budget,
    spent,
    remaining,
    progress_pct,
    item_count: itemBalances.length,
    approval_count: approvalCount,
    items: itemBalances,
  }
}

export function formatBaht(value: number): string {
  const num = Number.isFinite(value) ? value : 0
  return num.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export function formatQty(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '-'
  return Number.isInteger(value)
    ? value.toLocaleString('th-TH')
    : value.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
}

const THAI_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
]

export function formatThaiDate(isoDate: string | null | undefined): string {
  if (!isoDate) return '-'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim())
  if (!match) return isoDate
  const year = Number(match[1])
  const monthIdx = Number(match[2]) - 1
  const day = Number(match[3])
  if (monthIdx < 0 || monthIdx > 11 || day < 1 || day > 31) return isoDate
  const beYear = year > 2400 ? year : year + 543
  return `${day} ${THAI_MONTHS[monthIdx]} ${beYear}`
}

const THAI_NUMS = ['', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า']
const THAI_POS = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน']

function integerToThaiWords(n: number): string {
  if (n === 0) return 'ศูนย์'
  const str = String(Math.floor(Math.abs(n)))
  if (str.length > 6) {
    const head = Number(str.slice(0, -6))
    const tail = Number(str.slice(-6))
    return integerToThaiWords(head) + 'ล้าน' + (tail > 0 ? integerToThaiWords(tail) : '')
  }
  let out = ''
  const len = str.length
  for (let i = 0; i < len; i++) {
    const digit = Number(str[i])
    const pos = len - i - 1
    if (digit === 0) continue
    if (pos === 0 && digit === 1 && len > 1) {
      out += 'เอ็ด'
    } else if (pos === 1 && digit === 2) {
      out += 'ยี่สิบ'
    } else if (pos === 1 && digit === 1) {
      out += 'สิบ'
    } else {
      out += THAI_NUMS[digit] + THAI_POS[pos]
    }
  }
  return out
}

export function numberToThaiText(amount: number): string {
  if (!Number.isFinite(amount)) return 'ศูนย์บาทถ้วน'
  const rounded = roundCurrency(Math.abs(amount))
  const baht = Math.floor(rounded)
  const satang = Math.round((rounded - baht) * 100)
  const prefix = amount < 0 ? 'ลบ' : ''

  if (baht === 0 && satang === 0) return 'ศูนย์บาทถ้วน'

  let text = prefix
  if (baht > 0) {
    text += `${integerToThaiWords(baht)}บาท`
  }
  if (satang === 0) {
    text += 'ถ้วน'
  } else {
    text += `${integerToThaiWords(satang)}สตางค์`
  }
  return text
}

export function escapeHtml(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
