'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase'
import { getSession } from '@/lib/session'
import { logActivity } from '@/lib/audit'
import {
  canAccessProject,
  canManageAllProjects,
  computeLineAmount,
  DEFAULT_PROJECT_SETTINGS,
  isProjectDepartmentGroup,
  isProjectStatus,
  roundCurrency,
  type ProjectApprovalItemSnapshot,
  type ProjectDepartmentGroup,
  type ProjectSettings,
  type ProjectStaffOption,
  type ProjectStatus,
  type SchoolProject,
  type SchoolProjectApproval,
  type SchoolProjectItem,
  type SchoolProjectSchoolInfo,
  type SchoolProjectTransaction,
} from '@/lib/projects'

async function requireProjectSession() {
  const session = await getSession(true)
  if (!session?.userId) throw new Error('กรุณาเข้าสู่ระบบก่อนใช้งาน')
  if (session.mustChangePassword) throw new Error('กรุณาเปลี่ยนรหัสผ่านก่อนใช้งาน')
  if (!session.schoolId) throw new Error('กรุณากำหนดโรงเรียนก่อนใช้งานโมดูลบริหารโครงการ')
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
  return (
    error.code === 'PGRST205' ||
    error.code === '42P01' ||
    msg.includes('school_projects') ||
    msg.includes('school_project_settings')
  )
}

function asNumber(value: unknown, fallback = 0): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function asNullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function normalizeProjectRow(row: Record<string, unknown>): SchoolProject {
  return {
    id: String(row.id),
    school_id: String(row.school_id),
    fiscal_year: String(row.fiscal_year || '2569'),
    name: String(row.name || ''),
    department_group: isProjectDepartmentGroup(row.department_group)
      ? row.department_group
      : 'บริหารวิชาการ',
    budget: roundCurrency(asNumber(row.budget, 0)),
    status: isProjectStatus(row.status) ? row.status : 'อนุมัติ',
    handler_user_id: row.handler_user_id ? String(row.handler_user_id) : null,
    handler_name: String(row.handler_name || ''),
    planned_date: row.planned_date ? String(row.planned_date).slice(0, 10) : null,
    created_by: row.created_by ? String(row.created_by) : null,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
  }
}

function normalizeItemRow(row: Record<string, unknown>): SchoolProjectItem {
  return {
    id: String(row.id),
    school_id: String(row.school_id),
    project_id: String(row.project_id),
    name: String(row.name || ''),
    qty: asNullableNumber(row.qty),
    unit: String(row.unit || ''),
    unit_price: asNullableNumber(row.unit_price),
    total_amount: roundCurrency(asNumber(row.total_amount, 0)),
    order_number: Math.trunc(asNumber(row.order_number, 0)),
  }
}

function normalizeApprovalRow(row: Record<string, unknown>): SchoolProjectApproval {
  const rawSnap = Array.isArray(row.items_snapshot) ? row.items_snapshot : []
  const items_snapshot: ProjectApprovalItemSnapshot[] = rawSnap.map(entry => {
    const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>
    return {
      item_id: rec.item_id ? String(rec.item_id) : null,
      name: String(rec.name || ''),
      qty: asNullableNumber(rec.qty),
      unit: String(rec.unit || ''),
      unit_price: asNullableNumber(rec.unit_price),
      total_amount: roundCurrency(asNumber(rec.total_amount, 0)),
    }
  })
  return {
    id: String(row.id),
    school_id: String(row.school_id),
    project_id: String(row.project_id),
    wave: Math.max(1, Math.trunc(asNumber(row.wave, 1))),
    approval_date: String(row.approval_date || '').slice(0, 10),
    total_amount: roundCurrency(asNumber(row.total_amount, 0)),
    items_snapshot,
    with_plan: Boolean(row.with_plan),
    plan_detail: String(row.plan_detail || ''),
    estimator_1: String(row.estimator_1 || ''),
    estimator_2: String(row.estimator_2 || ''),
    handler_name: String(row.handler_name || ''),
    request_id: row.request_id ? String(row.request_id) : null,
    created_by: row.created_by ? String(row.created_by) : null,
    created_at: String(row.created_at || ''),
  }
}

function normalizeTxRow(row: Record<string, unknown>): SchoolProjectTransaction {
  return {
    id: String(row.id),
    school_id: String(row.school_id),
    project_id: String(row.project_id),
    approval_id: String(row.approval_id),
    item_id: row.item_id ? String(row.item_id) : null,
    wave: Math.max(1, Math.trunc(asNumber(row.wave, 1))),
    tx_date: String(row.tx_date || '').slice(0, 10),
    item_name: String(row.item_name || ''),
    qty: asNullableNumber(row.qty),
    unit: String(row.unit || ''),
    unit_price: asNullableNumber(row.unit_price),
    total_amount: roundCurrency(asNumber(row.total_amount, 0)),
    created_at: String(row.created_at || ''),
  }
}

async function assertProjectAccess(
  db: ReturnType<typeof createServerClient>,
  session: { userId: string; role: string; schoolId: string; fullName: string },
  projectId: string,
): Promise<SchoolProject> {
  const { data, error } = await db
    .from('school_projects')
    .select('*')
    .eq('id', projectId)
    .eq('school_id', session.schoolId)
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!data) throw new Error('ไม่พบโครงการที่ระบุ')

  const project = normalizeProjectRow(data as Record<string, unknown>)
  if (!canAccessProject(session, project)) {
    throw new Error('ไม่มีสิทธิ์จัดการโครงการนี้')
  }
  return project
}

export type ProjectsWorkspacePayload = {
  migrationMissing: boolean
  school: SchoolProjectSchoolInfo
  settings: ProjectSettings
  staff: ProjectStaffOption[]
  projects: SchoolProject[]
  items: SchoolProjectItem[]
  approvals: SchoolProjectApproval[]
  transactions: SchoolProjectTransaction[]
  canManageAll: boolean
  canEditSettings: boolean
  currentUser: { id: string; fullName: string; role: string }
}

export async function fetchProjectsWorkspace(): Promise<ProjectsWorkspacePayload> {
  const session = await requireProjectSession()
  const db = createServerClient()
  const canManageAll = canManageAllProjects(session.role)

  const [schoolRes, staffRes, settingsRes] = await Promise.all([
    db
      .from('schools')
      .select('id, name, address, director_name, logo_url')
      .eq('id', session.schoolId)
      .maybeSingle(),
    db
      .from('users')
      .select('id, full_name, role, position')
      .eq('school_id', session.schoolId)
      .order('full_name', { ascending: true }),
    db
      .from('school_project_settings')
      .select('*')
      .eq('school_id', session.schoolId)
      .maybeSingle(),
  ])

  const schoolRow = (schoolRes.data || {}) as Record<string, unknown>
  const school: SchoolProjectSchoolInfo = {
    id: session.schoolId,
    name: String(schoolRow.name || 'โรงเรียน'),
    address: String(schoolRow.address || ''),
    director_name: String(schoolRow.director_name || ''),
    logo_url: schoolRow.logo_url ? String(schoolRow.logo_url) : null,
  }

  const staff: ProjectStaffOption[] = ((staffRes.data || []) as Record<string, unknown>[]).map(u => ({
    id: String(u.id),
    full_name: String(u.full_name || ''),
    role: String(u.role || 'teacher'),
    position: u.position ? String(u.position) : null,
  }))

  const defaultSettings: ProjectSettings = {
    school_id: session.schoolId,
    ...DEFAULT_PROJECT_SETTINGS,
  }

  if (settingsRes.error && isMissingTableError(settingsRes.error)) {
    return {
      migrationMissing: true,
      school,
      settings: defaultSettings,
      staff,
      projects: [],
      items: [],
      approvals: [],
      transactions: [],
      canManageAll,
      canEditSettings: canManageAll,
      currentUser: { id: session.userId, fullName: session.fullName, role: session.role },
    }
  }

  const sRow = (settingsRes.data || {}) as Record<string, unknown>
  const settings: ProjectSettings = {
    school_id: session.schoolId,
    fiscal_year: String(sRow.fiscal_year || DEFAULT_PROJECT_SETTINGS.fiscal_year),
    planning_head: String(sRow.planning_head || ''),
    finance_name: String(sRow.finance_name || ''),
    purchasing_name: String(sRow.purchasing_name || ''),
    head_academic: String(sRow.head_academic || ''),
    head_general: String(sRow.head_general || ''),
    head_budget: String(sRow.head_budget || ''),
    head_personnel: String(sRow.head_personnel || ''),
    price_estimator_1: String(sRow.price_estimator_1 || ''),
    price_estimator_2: String(sRow.price_estimator_2 || ''),
  }

  const [projectsRes, itemsRes, approvalsRes, txRes] = await Promise.all([
    db
      .from('school_projects')
      .select('*')
      .eq('school_id', session.schoolId)
      .order('created_at', { ascending: false }),
    db
      .from('school_project_items')
      .select('*')
      .eq('school_id', session.schoolId)
      .order('order_number', { ascending: true })
      .order('created_at', { ascending: true }),
    db
      .from('school_project_approvals')
      .select('*')
      .eq('school_id', session.schoolId)
      .order('approval_date', { ascending: false })
      .order('wave', { ascending: false }),
    db
      .from('school_project_transactions')
      .select('*')
      .eq('school_id', session.schoolId)
      .order('tx_date', { ascending: false })
      .order('created_at', { ascending: false }),
  ])

  if (projectsRes.error && isMissingTableError(projectsRes.error)) {
    return {
      migrationMissing: true,
      school,
      settings,
      staff,
      projects: [],
      items: [],
      approvals: [],
      transactions: [],
      canManageAll,
      canEditSettings: canManageAll,
      currentUser: { id: session.userId, fullName: session.fullName, role: session.role },
    }
  }

  const allProjects = ((projectsRes.data || []) as Record<string, unknown>[]).map(normalizeProjectRow)
  const visibleProjects = canManageAll
    ? allProjects
    : allProjects.filter(project => canAccessProject(session, project))

  const visibleProjectIds = new Set(visibleProjects.map(p => p.id))
  const items = ((itemsRes.data || []) as Record<string, unknown>[])
    .map(normalizeItemRow)
    .filter(item => visibleProjectIds.has(item.project_id))
  const approvals = ((approvalsRes.data || []) as Record<string, unknown>[])
    .map(normalizeApprovalRow)
    .filter(a => visibleProjectIds.has(a.project_id))
  const transactions = ((txRes.data || []) as Record<string, unknown>[])
    .map(normalizeTxRow)
    .filter(tx => visibleProjectIds.has(tx.project_id))

  return {
    migrationMissing: false,
    school,
    settings,
    staff,
    projects: visibleProjects,
    items,
    approvals,
    transactions,
    canManageAll,
    canEditSettings: canManageAll,
    currentUser: { id: session.userId, fullName: session.fullName, role: session.role },
  }
}

export async function saveProjectSettings(input: Omit<ProjectSettings, 'school_id'>) {
  const session = await requireProjectSession()
  if (!canManageAllProjects(session.role)) {
    throw new Error('เฉพาะผู้ดูแลระบบหรือผู้บริหารสถานศึกษาเท่านั้นที่แก้ไขตั้งค่าโครงการได้')
  }

  const db = createServerClient()
  const payload = {
    school_id: session.schoolId,
    fiscal_year: (input.fiscal_year || '2569').trim(),
    planning_head: (input.planning_head || '').trim(),
    finance_name: (input.finance_name || '').trim(),
    purchasing_name: (input.purchasing_name || '').trim(),
    head_academic: (input.head_academic || '').trim(),
    head_general: (input.head_general || '').trim(),
    head_budget: (input.head_budget || '').trim(),
    head_personnel: (input.head_personnel || '').trim(),
    price_estimator_1: (input.price_estimator_1 || '').trim(),
    price_estimator_2: (input.price_estimator_2 || '').trim(),
    updated_by: session.userId,
    updated_at: new Date().toISOString(),
  }

  const { error } = await db
    .from('school_project_settings')
    .upsert(payload, { onConflict: 'school_id' })

  if (error) throw new Error(error.message)

  await logActivity({
    schoolId: session.schoolId,
    action: 'update',
    module: 'projects',
    targetType: 'school_project_settings',
    targetId: session.schoolId,
    targetLabel: `ปีงบประมาณ ${payload.fiscal_year}`,
    description: `บันทึกตั้งค่าผู้รับผิดชอบงานโครงการ ปีงบประมาณ ${payload.fiscal_year}`,
  })

  revalidatePath('/projects')
  return { ok: true }
}

export type SaveProjectInput = {
  id?: string
  fiscal_year: string
  name: string
  department_group: ProjectDepartmentGroup
  budget: number
  status?: ProjectStatus
  handler_user_id?: string | null
  handler_name?: string
  planned_date?: string | null
  initial_items?: Array<{
    name: string
    qty?: number | string | null
    unit?: string
    unit_price?: number | string | null
    total_amount?: number | string | null
  }>
}

export async function saveProject(input: SaveProjectInput) {
  const session = await requireProjectSession()
  const db = createServerClient()
  const name = (input.name || '').trim()
  if (!name) throw new Error('กรุณาระบุชื่อโครงการ')
  if (!isProjectDepartmentGroup(input.department_group)) {
    throw new Error('กลุ่มบริหารไม่ถูกต้อง')
  }
  const budget = roundCurrency(Number(input.budget))
  if (!Number.isFinite(budget) || budget < 0) {
    throw new Error('งบประมาณต้องเป็นตัวเลขที่ไม่ติดลบ')
  }
  const status: ProjectStatus = input.status && isProjectStatus(input.status) ? input.status : 'อนุมัติ'
  const fiscalYear = (input.fiscal_year || '2569').trim()
  const plannedDate = input.planned_date && /^\d{4}-\d{2}-\d{2}$/.test(input.planned_date)
    ? input.planned_date
    : null

  const canManageAll = canManageAllProjects(session.role)
  const handlerUserId = canManageAll ? (input.handler_user_id || null) : session.userId
  const handlerName = canManageAll
    ? (input.handler_name || '').trim() || session.fullName
    : session.fullName

  if (input.id) {
    const existing = await assertProjectAccess(db, session, input.id)
    // Check budget cannot be lower than already disbursed
    const { data: txData, error: txErr } = await db
      .from('school_project_transactions')
      .select('total_amount')
      .eq('project_id', existing.id)
      .eq('school_id', session.schoolId)
    if (txErr) throw new Error(txErr.message)
    const spent = roundCurrency(
      ((txData || []) as Record<string, unknown>[]).reduce((s, r) => s + asNumber(r.total_amount), 0),
    )
    if (budget + 0.009 < spent) {
      throw new Error(`งบประมาณใหม่ (${budget.toLocaleString('th-TH')} บาท) น้อยกว่ายอดที่เบิกจ่ายไปแล้ว (${spent.toLocaleString('th-TH')} บาท)`)
    }

    const { error } = await db
      .from('school_projects')
      .update({
        fiscal_year: fiscalYear,
        name,
        department_group: input.department_group,
        budget,
        status,
        handler_user_id: handlerUserId,
        handler_name: handlerName,
        planned_date: plannedDate,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existing.id)
      .eq('school_id', session.schoolId)

    if (error) throw new Error(error.message)

    await logActivity({
      schoolId: session.schoolId,
      action: 'update',
      module: 'projects',
      targetType: 'school_project',
      targetId: existing.id,
      targetLabel: name,
      description: `แก้ไขโครงการ ${name} (งบประมาณ ${budget.toLocaleString('th-TH')} บาท)`,
    })

    revalidatePath('/projects')
    return { ok: true, projectId: existing.id }
  }

  // Create new project
  const { data: created, error } = await db
    .from('school_projects')
    .insert({
      school_id: session.schoolId,
      fiscal_year: fiscalYear,
      name,
      department_group: input.department_group,
      budget,
      status,
      handler_user_id: handlerUserId,
      handler_name: handlerName,
      planned_date: plannedDate,
      created_by: session.userId,
    })
    .select('id')
    .single()

  if (error || !created) throw new Error(error?.message || 'สร้างโครงการไม่สำเร็จ')
  const projectId = String((created as Record<string, unknown>).id)

  // Insert optional inline materials
  const rawItems = Array.isArray(input.initial_items) ? input.initial_items : []
  const validItems = rawItems
    .map((row, idx) => {
      const itemName = (row.name || '').trim()
      if (!itemName) return null
      const calc = computeLineAmount({
        qty: row.qty,
        unitPrice: row.unit_price,
        totalAmount: row.total_amount,
      })
      return {
        school_id: session.schoolId,
        project_id: projectId,
        name: itemName,
        qty: calc.qty,
        unit: (row.unit || '').trim(),
        unit_price: calc.unitPrice,
        total_amount: calc.totalAmount,
        order_number: idx + 1,
      }
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)

  if (validItems.length > 0) {
    const { error: itemErr } = await db.from('school_project_items').insert(validItems)
    if (itemErr) {
      await db.from('school_projects').delete().eq('id', projectId).eq('school_id', session.schoolId)
      throw new Error(`บันทึกรายการวัสดุไม่สำเร็จ: ${itemErr.message}`)
    }
  }

  await logActivity({
    schoolId: session.schoolId,
    action: 'create',
    module: 'projects',
    targetType: 'school_project',
    targetId: projectId,
    targetLabel: name,
    description: `สร้างโครงการ ${name} (${input.department_group}) งบประมาณ ${budget.toLocaleString('th-TH')} บาท`,
  })

  revalidatePath('/projects')
  return { ok: true, projectId }
}

export async function deleteProject(projectId: string) {
  const session = await requireProjectSession()
  const db = createServerClient()
  const existing = await assertProjectAccess(db, session, projectId)

  const { error } = await db
    .from('school_projects')
    .delete()
    .eq('id', existing.id)
    .eq('school_id', session.schoolId)

  if (error) throw new Error(error.message)

  await logActivity({
    schoolId: session.schoolId,
    action: 'delete',
    module: 'projects',
    targetType: 'school_project',
    targetId: existing.id,
    targetLabel: existing.name,
    description: `ลบโครงการ ${existing.name}`,
  })

  revalidatePath('/projects')
  return { ok: true }
}

export async function saveProjectItemsBatch(
  projectId: string,
  rows: Array<{
    name: string
    qty?: number | string | null
    unit?: string
    unit_price?: number | string | null
    total_amount?: number | string | null
  }>,
) {
  const session = await requireProjectSession()
  const db = createServerClient()
  const project = await assertProjectAccess(db, session, projectId)

  const { data: existingRows } = await db
    .from('school_project_items')
    .select('order_number')
    .eq('project_id', project.id)
    .eq('school_id', session.schoolId)
    .order('order_number', { ascending: false })
    .limit(1)

  const baseOrder = existingRows && existingRows.length > 0
    ? asNumber((existingRows[0] as Record<string, unknown>).order_number, 0)
    : 0

  const payload = rows
    .map((row, idx) => {
      const name = (row.name || '').trim()
      if (!name) return null
      const calc = computeLineAmount({
        qty: row.qty,
        unitPrice: row.unit_price,
        totalAmount: row.total_amount,
      })
      return {
        school_id: session.schoolId,
        project_id: project.id,
        name,
        qty: calc.qty,
        unit: (row.unit || '').trim(),
        unit_price: calc.unitPrice,
        total_amount: calc.totalAmount,
        order_number: baseOrder + idx + 1,
      }
    })
    .filter((row): row is NonNullable<typeof row> => row !== null)

  if (payload.length === 0) {
    throw new Error('กรุณากรอกรายการวัสดุอย่างน้อย 1 รายการ')
  }

  const { error } = await db.from('school_project_items').insert(payload)
  if (error) throw new Error(error.message)

  await logActivity({
    schoolId: session.schoolId,
    action: 'create',
    module: 'projects',
    targetType: 'school_project_items',
    targetId: project.id,
    targetLabel: project.name,
    description: `เพิ่มรายการวัสดุ ${payload.length} รายการ ในโครงการ ${project.name}`,
  })

  revalidatePath('/projects')
  return { ok: true, count: payload.length }
}

export async function updateProjectItem(
  itemId: string,
  input: {
    name: string
    qty?: number | string | null
    unit?: string
    unit_price?: number | string | null
    total_amount?: number | string | null
  },
) {
  const session = await requireProjectSession()
  const db = createServerClient()

  const { data: itemData, error: itemErr } = await db
    .from('school_project_items')
    .select('*')
    .eq('id', itemId)
    .eq('school_id', session.schoolId)
    .maybeSingle()

  if (itemErr) throw new Error(itemErr.message)
  if (!itemData) throw new Error('ไม่พบรายการวัสดุที่ระบุ')

  const item = normalizeItemRow(itemData as Record<string, unknown>)
  await assertProjectAccess(db, session, item.project_id)

  const name = (input.name || '').trim()
  if (!name) throw new Error('กรุณาระบุชื่อรายการวัสดุ')

  const calc = computeLineAmount({
    qty: input.qty,
    unitPrice: input.unit_price,
    totalAmount: input.total_amount,
  })

  // Guard against reducing below already disbursed qty/amount
  const { data: txRows, error: txErr } = await db
    .from('school_project_transactions')
    .select('qty, total_amount')
    .eq('item_id', item.id)
    .eq('school_id', session.schoolId)

  if (txErr) throw new Error(txErr.message)
  const usedQty = roundCurrency(
    ((txRows || []) as Record<string, unknown>[]).reduce((s, r) => s + asNumber(r.qty), 0),
  )
  const usedAmount = roundCurrency(
    ((txRows || []) as Record<string, unknown>[]).reduce((s, r) => s + asNumber(r.total_amount), 0),
  )

  if (calc.qty !== null && calc.qty + 0.0001 < usedQty) {
    throw new Error(`ไม่สามารถลดจำนวนต่ำกว่าที่เบิกจ่ายไปแล้ว (${usedQty})`)
  }
  if (calc.totalAmount + 0.009 < usedAmount) {
    throw new Error(`ไม่สามารถลดวงเงินต่ำกว่ายอดที่เบิกจ่ายไปแล้ว (${usedAmount.toLocaleString('th-TH')} บาท)`)
  }

  const { error } = await db
    .from('school_project_items')
    .update({
      name,
      qty: calc.qty,
      unit: (input.unit || '').trim(),
      unit_price: calc.unitPrice,
      total_amount: calc.totalAmount,
      updated_at: new Date().toISOString(),
    })
    .eq('id', item.id)
    .eq('school_id', session.schoolId)

  if (error) throw new Error(error.message)

  revalidatePath('/projects')
  return { ok: true }
}

export async function deleteProjectItem(itemId: string) {
  const session = await requireProjectSession()
  const db = createServerClient()

  const { data: itemData, error: itemErr } = await db
    .from('school_project_items')
    .select('*')
    .eq('id', itemId)
    .eq('school_id', session.schoolId)
    .maybeSingle()

  if (itemErr) throw new Error(itemErr.message)
  if (!itemData) throw new Error('ไม่พบรายการวัสดุที่ระบุ')

  const item = normalizeItemRow(itemData as Record<string, unknown>)
  await assertProjectAccess(db, session, item.project_id)

  const { count, error: txErr } = await db
    .from('school_project_transactions')
    .select('id', { count: 'exact', head: true })
    .eq('item_id', item.id)
    .eq('school_id', session.schoolId)

  if (txErr) throw new Error(txErr.message)
  if ((count || 0) > 0) {
    throw new Error('ไม่สามารถลบรายการนี้ได้ เนื่องจากมีการเบิกจ่ายแล้ว (กรุณายกเลิกคำขออนุมัติที่เกี่ยวข้องก่อน)')
  }

  const { error } = await db
    .from('school_project_items')
    .delete()
    .eq('id', item.id)
    .eq('school_id', session.schoolId)

  if (error) throw new Error(error.message)

  revalidatePath('/projects')
  return { ok: true }
}

export type ApprovalItemRequest = {
  item_id: string
  qty?: number | null
  total_amount?: number | null
}

export type CreateApprovalInput = {
  project_id: string
  approval_date: string
  with_plan?: boolean
  plan_detail?: string
  estimator_1?: string
  estimator_2?: string
  handler_name?: string
  request_id?: string
  items: ApprovalItemRequest[]
}

export async function createProjectApproval(input: CreateApprovalInput) {
  const session = await requireProjectSession()
  const db = createServerClient()
  const project = await assertProjectAccess(db, session, input.project_id)

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.approval_date || '')) {
    throw new Error('กรุณาระบุวันที่ขออนุมัติให้ถูกต้อง')
  }

  const requestId = (input.request_id || '').trim() || null
  if (requestId) {
    const { data: dup } = await db
      .from('school_project_approvals')
      .select('*')
      .eq('school_id', session.schoolId)
      .eq('request_id', requestId)
      .maybeSingle()
    if (dup) {
      return { ok: true, approval: normalizeApprovalRow(dup as Record<string, unknown>), deduplicated: true }
    }
  }

  const [itemsRes, txRes, approvalsRes] = await Promise.all([
    db
      .from('school_project_items')
      .select('*')
      .eq('project_id', project.id)
      .eq('school_id', session.schoolId),
    db
      .from('school_project_transactions')
      .select('*')
      .eq('project_id', project.id)
      .eq('school_id', session.schoolId),
    db
      .from('school_project_approvals')
      .select('wave')
      .eq('project_id', project.id)
      .eq('school_id', session.schoolId)
      .order('wave', { ascending: false })
      .limit(1),
  ])

  const projectItems = ((itemsRes.data || []) as Record<string, unknown>[]).map(normalizeItemRow)
  const existingTx = ((txRes.data || []) as Record<string, unknown>[]).map(normalizeTxRow)
  const itemById = new Map(projectItems.map(i => [i.id, i]))

  const usedByItem = new Map<string, { qty: number; amount: number }>()
  let totalProjectSpent = 0
  for (const tx of existingTx) {
    totalProjectSpent = roundCurrency(totalProjectSpent + tx.total_amount)
    if (!tx.item_id) continue
    const prev = usedByItem.get(tx.item_id) || { qty: 0, amount: 0 }
    prev.qty = roundCurrency(prev.qty + Number(tx.qty || 0))
    prev.amount = roundCurrency(prev.amount + tx.total_amount)
    usedByItem.set(tx.item_id, prev)
  }

  const snapshots: ProjectApprovalItemSnapshot[] = []
  let requestTotal = 0

  for (const req of input.items || []) {
    const item = itemById.get(req.item_id)
    if (!item) throw new Error('พบรายการวัสดุที่ไม่ได้อยู่ในโครงการนี้')
    const used = usedByItem.get(item.id) || { qty: 0, amount: 0 }
    const isLumpSum = item.qty === null || item.qty <= 0

    if (isLumpSum) {
      const amount = roundCurrency(Number(req.total_amount ?? 0))
      if (!Number.isFinite(amount) || amount <= 0) continue
      const remainingAmount = roundCurrency(item.total_amount - used.amount)
      if (amount > remainingAmount + 0.01) {
        throw new Error(`รายการ "${item.name}" ขอเบิกเกินยอดคงเหลือ (${remainingAmount.toLocaleString('th-TH')} บาท)`)
      }
      snapshots.push({
        item_id: item.id,
        name: item.name,
        qty: null,
        unit: item.unit || 'เหมาจ่าย',
        unit_price: null,
        total_amount: amount,
      })
      requestTotal = roundCurrency(requestTotal + amount)
    } else {
      const reqQty = roundCurrency(Number(req.qty ?? 0))
      if (!Number.isFinite(reqQty) || reqQty <= 0) continue
      const remainingQty = roundCurrency(Number(item.qty) - used.qty)
      if (reqQty > remainingQty + 0.0001) {
        throw new Error(`รายการ "${item.name}" ขอเบิกเกินจำนวนคงเหลือ (${remainingQty} ${item.unit})`)
      }
      const unitPrice = item.unit_price !== null
        ? item.unit_price
        : Number(item.qty) > 0
          ? roundCurrency(item.total_amount / Number(item.qty))
          : 0
      const lineTotal = roundCurrency(reqQty * unitPrice)
      snapshots.push({
        item_id: item.id,
        name: item.name,
        qty: reqQty,
        unit: item.unit,
        unit_price: unitPrice,
        total_amount: lineTotal,
      })
      requestTotal = roundCurrency(requestTotal + lineTotal)
    }
  }

  if (snapshots.length === 0) {
    throw new Error('กรุณาเลือกรายการที่ต้องการขออนุมัติอย่างน้อย 1 รายการ')
  }

  const remainingBudget = roundCurrency(project.budget - totalProjectSpent)
  if (requestTotal > remainingBudget + 0.01) {
    throw new Error(
      `ยอดขออนุมัติ (${requestTotal.toLocaleString('th-TH')} บาท) เกินงบประมาณคงเหลือของโครงการ (${remainingBudget.toLocaleString('th-TH')} บาท)`,
    )
  }

  const lastWave = approvalsRes.data && approvalsRes.data.length > 0
    ? asNumber((approvalsRes.data[0] as Record<string, unknown>).wave, 0)
    : 0
  const nextWave = lastWave + 1

  const { data: approvalRow, error: approvalErr } = await db
    .from('school_project_approvals')
    .insert({
      school_id: session.schoolId,
      project_id: project.id,
      wave: nextWave,
      approval_date: input.approval_date,
      total_amount: requestTotal,
      items_snapshot: snapshots,
      with_plan: Boolean(input.with_plan),
      plan_detail: (input.plan_detail || '').trim(),
      estimator_1: (input.estimator_1 || '').trim(),
      estimator_2: (input.estimator_2 || '').trim(),
      handler_name: (input.handler_name || project.handler_name || session.fullName).trim(),
      request_id: requestId,
      created_by: session.userId,
    })
    .select('*')
    .single()

  if (approvalErr || !approvalRow) {
    throw new Error(approvalErr?.message || 'สร้างบันทึกขออนุมัติไม่สำเร็จ')
  }

  const approval = normalizeApprovalRow(approvalRow as Record<string, unknown>)

  const txPayload = snapshots.map(snap => ({
    school_id: session.schoolId,
    project_id: project.id,
    approval_id: approval.id,
    item_id: snap.item_id,
    wave: nextWave,
    tx_date: input.approval_date,
    item_name: snap.name,
    qty: snap.qty,
    unit: snap.unit,
    unit_price: snap.unit_price,
    total_amount: snap.total_amount,
  }))

  const { error: txInsertErr } = await db.from('school_project_transactions').insert(txPayload)
  if (txInsertErr) {
    // Rollback approval header if transaction lines fail
    await db.from('school_project_approvals').delete().eq('id', approval.id).eq('school_id', session.schoolId)
    throw new Error(`บันทึกรายการเบิกจ่ายไม่สำเร็จ: ${txInsertErr.message}`)
  }

  await logActivity({
    schoolId: session.schoolId,
    action: 'create',
    module: 'projects',
    targetType: 'school_project_approval',
    targetId: approval.id,
    targetLabel: `${project.name} (ครั้งที่ ${nextWave})`,
    description: `ขออนุมัติโครงการ ${project.name} ครั้งที่ ${nextWave} จำนวน ${requestTotal.toLocaleString('th-TH')} บาท`,
  })

  revalidatePath('/projects')
  return { ok: true, approval, deduplicated: false }
}

export async function editProjectApproval(
  approvalId: string,
  input: {
    approval_date: string
    with_plan?: boolean
    plan_detail?: string
    estimator_1?: string
    estimator_2?: string
    handler_name?: string
    items: ApprovalItemRequest[]
  },
) {
  const session = await requireProjectSession()
  const db = createServerClient()

  const { data: existingRow, error: fetchErr } = await db
    .from('school_project_approvals')
    .select('*')
    .eq('id', approvalId)
    .eq('school_id', session.schoolId)
    .maybeSingle()

  if (fetchErr) throw new Error(fetchErr.message)
  if (!existingRow) throw new Error('ไม่พบประวัติขออนุมัติที่ระบุ')

  const existing = normalizeApprovalRow(existingRow as Record<string, unknown>)
  const project = await assertProjectAccess(db, session, existing.project_id)

  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.approval_date || '')) {
    throw new Error('กรุณาระบุวันที่ขออนุมัติให้ถูกต้อง')
  }

  const [itemsRes, otherTxRes] = await Promise.all([
    db
      .from('school_project_items')
      .select('*')
      .eq('project_id', project.id)
      .eq('school_id', session.schoolId),
    db
      .from('school_project_transactions')
      .select('*')
      .eq('project_id', project.id)
      .eq('school_id', session.schoolId)
      .neq('approval_id', existing.id),
  ])

  const projectItems = ((itemsRes.data || []) as Record<string, unknown>[]).map(normalizeItemRow)
  const otherTx = ((otherTxRes.data || []) as Record<string, unknown>[]).map(normalizeTxRow)
  const itemById = new Map(projectItems.map(i => [i.id, i]))

  const usedByItem = new Map<string, { qty: number; amount: number }>()
  let otherSpent = 0
  for (const tx of otherTx) {
    otherSpent = roundCurrency(otherSpent + tx.total_amount)
    if (!tx.item_id) continue
    const prev = usedByItem.get(tx.item_id) || { qty: 0, amount: 0 }
    prev.qty = roundCurrency(prev.qty + Number(tx.qty || 0))
    prev.amount = roundCurrency(prev.amount + tx.total_amount)
    usedByItem.set(tx.item_id, prev)
  }

  const snapshots: ProjectApprovalItemSnapshot[] = []
  let nextTotal = 0

  for (const req of input.items || []) {
    const item = itemById.get(req.item_id)
    if (!item) throw new Error('พบรายการวัสดุที่ไม่ได้อยู่ในโครงการนี้')
    const used = usedByItem.get(item.id) || { qty: 0, amount: 0 }
    const isLumpSum = item.qty === null || item.qty <= 0

    if (isLumpSum) {
      const amount = roundCurrency(Number(req.total_amount ?? 0))
      if (!Number.isFinite(amount) || amount <= 0) continue
      const remainingAmount = roundCurrency(item.total_amount - used.amount)
      if (amount > remainingAmount + 0.01) {
        throw new Error(`รายการ "${item.name}" เกินยอดคงเหลือ (${remainingAmount.toLocaleString('th-TH')} บาท)`)
      }
      snapshots.push({
        item_id: item.id,
        name: item.name,
        qty: null,
        unit: item.unit || 'เหมาจ่าย',
        unit_price: null,
        total_amount: amount,
      })
      nextTotal = roundCurrency(nextTotal + amount)
    } else {
      const reqQty = roundCurrency(Number(req.qty ?? 0))
      if (!Number.isFinite(reqQty) || reqQty <= 0) continue
      const remainingQty = roundCurrency(Number(item.qty) - used.qty)
      if (reqQty > remainingQty + 0.0001) {
        throw new Error(`รายการ "${item.name}" เกินจำนวนคงเหลือ (${remainingQty} ${item.unit})`)
      }
      const unitPrice = item.unit_price !== null
        ? item.unit_price
        : Number(item.qty) > 0
          ? roundCurrency(item.total_amount / Number(item.qty))
          : 0
      const lineTotal = roundCurrency(reqQty * unitPrice)
      snapshots.push({
        item_id: item.id,
        name: item.name,
        qty: reqQty,
        unit: item.unit,
        unit_price: unitPrice,
        total_amount: lineTotal,
      })
      nextTotal = roundCurrency(nextTotal + lineTotal)
    }
  }

  if (snapshots.length === 0) {
    throw new Error('ต้องมีรายการขออนุมัติอย่างน้อย 1 รายการ (หากต้องการยกเลิกทั้งหมดให้ใช้ปุ่มยกเลิก)')
  }

  const remainingBudget = roundCurrency(project.budget - otherSpent)
  if (nextTotal > remainingBudget + 0.01) {
    throw new Error(`ยอดรวมใหม่ (${nextTotal.toLocaleString('th-TH')} บาท) เกินงบคงเหลือ (${remainingBudget.toLocaleString('th-TH')} บาท)`)
  }

  // Replace transactions for this approval and update approval row
  const { error: delTxErr } = await db
    .from('school_project_transactions')
    .delete()
    .eq('approval_id', existing.id)
    .eq('school_id', session.schoolId)

  if (delTxErr) throw new Error(delTxErr.message)

  const txPayload = snapshots.map(snap => ({
    school_id: session.schoolId,
    project_id: project.id,
    approval_id: existing.id,
    item_id: snap.item_id,
    wave: existing.wave,
    tx_date: input.approval_date,
    item_name: snap.name,
    qty: snap.qty,
    unit: snap.unit,
    unit_price: snap.unit_price,
    total_amount: snap.total_amount,
  }))

  const { error: insTxErr } = await db.from('school_project_transactions').insert(txPayload)
  if (insTxErr) throw new Error(insTxErr.message)

  const { data: updatedRow, error: updErr } = await db
    .from('school_project_approvals')
    .update({
      approval_date: input.approval_date,
      total_amount: nextTotal,
      items_snapshot: snapshots,
      with_plan: Boolean(input.with_plan),
      plan_detail: (input.plan_detail || '').trim(),
      estimator_1: (input.estimator_1 || '').trim(),
      estimator_2: (input.estimator_2 || '').trim(),
      handler_name: (input.handler_name || existing.handler_name || project.handler_name).trim(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', existing.id)
    .eq('school_id', session.schoolId)
    .select('*')
    .single()

  if (updErr || !updatedRow) throw new Error(updErr?.message || 'แก้ไขประวัติขออนุมัติไม่สำเร็จ')

  await logActivity({
    schoolId: session.schoolId,
    action: 'update',
    module: 'projects',
    targetType: 'school_project_approval',
    targetId: existing.id,
    targetLabel: `${project.name} (ครั้งที่ ${existing.wave})`,
    description: `แก้ไขขออนุมัติโครงการ ${project.name} ครั้งที่ ${existing.wave} เป็น ${nextTotal.toLocaleString('th-TH')} บาท`,
  })

  revalidatePath('/projects')
  return { ok: true, approval: normalizeApprovalRow(updatedRow as Record<string, unknown>) }
}

export async function deleteProjectApproval(approvalId: string) {
  const session = await requireProjectSession()
  const db = createServerClient()

  const { data: existingRow, error: fetchErr } = await db
    .from('school_project_approvals')
    .select('*')
    .eq('id', approvalId)
    .eq('school_id', session.schoolId)
    .maybeSingle()

  if (fetchErr) throw new Error(fetchErr.message)
  if (!existingRow) throw new Error('ไม่พบประวัติขออนุมัติที่ระบุ')

  const existing = normalizeApprovalRow(existingRow as Record<string, unknown>)
  const project = await assertProjectAccess(db, session, existing.project_id)

  // Deleting approval cascades its school_project_transactions (restores budget & item stock)
  const { error: delErr } = await db
    .from('school_project_approvals')
    .delete()
    .eq('id', existing.id)
    .eq('school_id', session.schoolId)

  if (delErr) throw new Error(delErr.message)

  // Renumber remaining waves sequentially (1, 2, 3...)
  const { data: remainingApprovals } = await db
    .from('school_project_approvals')
    .select('id, wave')
    .eq('project_id', project.id)
    .eq('school_id', session.schoolId)
    .order('wave', { ascending: true })
    .order('created_at', { ascending: true })

  const rows = (remainingApprovals || []) as Array<{ id: string; wave: number }>
  for (let i = 0; i < rows.length; i++) {
    const expectedWave = i + 1
    if (rows[i].wave !== expectedWave) {
      await db
        .from('school_project_approvals')
        .update({ wave: expectedWave })
        .eq('id', rows[i].id)
        .eq('school_id', session.schoolId)
      await db
        .from('school_project_transactions')
        .update({ wave: expectedWave })
        .eq('approval_id', rows[i].id)
        .eq('school_id', session.schoolId)
    }
  }

  await logActivity({
    schoolId: session.schoolId,
    action: 'delete',
    module: 'projects',
    targetType: 'school_project_approval',
    targetId: existing.id,
    targetLabel: `${project.name} (ครั้งที่ ${existing.wave})`,
    description: `ยกเลิกคำขออนุมัติโครงการ ${project.name} ครั้งที่ ${existing.wave} และคืนงบประมาณ ${existing.total_amount.toLocaleString('th-TH')} บาท`,
  })

  revalidatePath('/projects')
  return { ok: true }
}
