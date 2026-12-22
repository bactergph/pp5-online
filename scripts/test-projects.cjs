const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const assert = require('node:assert/strict')
const ts = require('typescript')

const cache = {}
function loadTs(file) {
  const abs = path.resolve(file)
  if (cache[abs]) return cache[abs]
  const exports = {}
  cache[abs] = exports
  const compiled = ts.transpileModule(fs.readFileSync(abs, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText
  vm.runInNewContext(compiled, {
    exports,
    require: name => {
      if (name.startsWith('.')) {
        return loadTs(path.resolve(path.dirname(abs), name + '.ts'))
      }
      return require(name)
    },
  })
  return exports
}

const projects = loadTs('lib/projects.ts')
const docs = loadTs('lib/project-documents.ts')
const schoolPath = loadTs('lib/school-path.ts')

// 0. Reserved route guard (must never be treated as a school code)
assert.equal(schoolPath.isReservedSchoolPathSegment('projects'), true)
assert.equal(schoolPath.isSchoolCodeSegment('projects'), false)

// 1. Line amount calculation
assert.deepEqual(
  { ...projects.computeLineAmount({ qty: 10, unitPrice: 125 }) },
  { qty: 10, unitPrice: 125, totalAmount: 1250 },
)
assert.deepEqual(
  { ...projects.computeLineAmount({ qty: null, unitPrice: null, totalAmount: 3500 }) },
  { qty: null, unitPrice: null, totalAmount: 3500 },
)
assert.deepEqual(
  { ...projects.computeLineAmount({ qty: 0, unitPrice: 0, totalAmount: 0 }) },
  { qty: null, unitPrice: null, totalAmount: 0 },
)
assert.throws(() => projects.computeLineAmount({ qty: -1, unitPrice: 100 }))
assert.throws(() => projects.computeLineAmount({ qty: 1, unitPrice: -5 }))

// 2. Thai baht text
assert.equal(projects.numberToThaiText(0), 'ศูนย์บาทถ้วน')
assert.equal(projects.numberToThaiText(1250), 'หนึ่งพันสองร้อยห้าสิบบาทถ้วน')
assert.equal(projects.numberToThaiText(21), 'ยี่สิบเอ็ดบาทถ้วน')
assert.equal(projects.numberToThaiText(101.5), 'หนึ่งร้อยเอ็ดบาทห้าสิบสตางค์')
assert.equal(projects.numberToThaiText(1000000), 'หนึ่งล้านบาทถ้วน')

// 3. Multi-row Excel/Sheets clipboard parser
const pasted = [
  'รายการ\tจำนวน\tหน่วย\tราคาต่อหน่วย\tรวมเงิน',
  '1\tกระดาษ A4\t10\tรีม\t120\t1200',
  'ค่าอาหารกลางวันวิทยากร\t3,500',
  'ปากกาไวท์บอร์ด\t24\tด้าม\t25',
].join('\n')
const parsed = projects.parseProjectItemsFromClipboard(pasted)
assert.equal(parsed.length, 3)
assert.equal(parsed[0].name, 'กระดาษ A4')
assert.equal(parsed[0].qty, 10)
assert.equal(parsed[0].total_amount, 1200)
assert.equal(parsed[1].name, 'ค่าอาหารกลางวันวิทยากร')
assert.equal(parsed[1].qty, null)
assert.equal(parsed[1].total_amount, 3500)
assert.equal(parsed[2].total_amount, 600)

// 4. Ledger summary & balance calculation
const summary = projects.computeProjectSummary(
  { id: 'p1', budget: 5000 },
  [
    { id: 'i1', school_id: 's1', project_id: 'p1', name: 'กระดาษ', qty: 10, unit: 'รีม', unit_price: 120, total_amount: 1200, order_number: 1 },
    { id: 'i2', school_id: 's1', project_id: 'p1', name: 'ค่าวิทยากร', qty: null, unit: 'เหมาจ่าย', unit_price: null, total_amount: 2000, order_number: 2 },
  ],
  [
    { id: 't1', school_id: 's1', project_id: 'p1', approval_id: 'a1', item_id: 'i1', wave: 1, tx_date: '2026-05-10', item_name: 'กระดาษ', qty: 4, unit: 'รีม', unit_price: 120, total_amount: 480, created_at: '' },
    { id: 't2', school_id: 's1', project_id: 'p1', approval_id: 'a1', item_id: 'i2', wave: 1, tx_date: '2026-05-10', item_name: 'ค่าวิทยากร', qty: null, unit: 'เหมาจ่าย', unit_price: null, total_amount: 1000, created_at: '' },
  ],
  1,
)
assert.equal(summary.spent, 1480)
assert.equal(summary.remaining, 3520)
assert.equal(summary.items[0].remaining_qty, 6)
assert.equal(summary.items[1].remaining_amount, 1000)

// 5. RBAC helper
assert.equal(projects.canManageAllProjects('admin'), true)
assert.equal(projects.canManageAllProjects('principal'), true)
assert.equal(projects.canManageAllProjects('teacher'), false)
assert.equal(
  projects.canAccessProject(
    { userId: 'u1', role: 'teacher', fullName: 'ครูสมชาย' },
    { handler_user_id: 'u1', handler_name: 'ครูสมชาย', created_by: 'u2' },
  ),
  true,
)
assert.equal(
  projects.canAccessProject(
    { userId: 'u9', role: 'teacher', fullName: 'ครูสมหญิง' },
    { handler_user_id: 'u1', handler_name: 'ครูสมชาย', created_by: 'u2' },
  ),
  false,
)

// 6. XSS safety in A4 Official Document & Completion Report builders
const xssName = '<script>alert("xss")</script>โครงการทดสอบ'
const htmlMemo = docs.buildApprovalDocumentHtml({
  school: { id: 's1', name: 'โรงเรียน<img src=x onerror=alert(1)>', address: '', director_name: 'ผอ.ทดสอบ', logo_url: null },
  settings: {
    school_id: 's1',
    fiscal_year: '2569',
    planning_head: 'นายแผน',
    finance_name: 'นางการเงิน',
    purchasing_name: 'นางพัสดุ',
    head_academic: 'นายวิชาการ',
    head_general: '',
    head_budget: '',
    head_personnel: '',
    price_estimator_1: 'นายหนึ่ง',
    price_estimator_2: 'นายสอง',
  },
  project: {
    id: 'p1',
    school_id: 's1',
    fiscal_year: '2569',
    name: xssName,
    department_group: 'บริหารวิชาการ',
    budget: 5000,
    status: 'อนุมัติ',
    handler_user_id: 'u1',
    handler_name: 'ครูสมชาย',
    planned_date: '2026-06-01',
    created_by: 'u1',
    created_at: '',
    updated_at: '',
  },
  approval: {
    id: 'a1',
    school_id: 's1',
    project_id: 'p1',
    wave: 1,
    approval_date: '2026-05-15',
    total_amount: 1200,
    items_snapshot: [
      { item_id: 'i1', name: '<b>กระดาษ A4</b>', qty: 10, unit: 'รีม', unit_price: 120, total_amount: 1200 },
    ],
    with_plan: true,
    plan_detail: '<svg onload=alert(1)>แผนงาน',
    estimator_1: 'นายหนึ่ง',
    estimator_2: 'นายสอง',
    handler_name: 'ครูสมชาย',
    request_id: 'REQ-1',
    created_by: 'u1',
    created_at: '',
  },
})
assert.ok(!htmlMemo.includes('<script>'), 'Must escape script tags in memo')
assert.ok(!htmlMemo.includes('<img src=x onerror='), 'Must escape img tags in school name')
assert.ok(!htmlMemo.includes('<svg onload='), 'Must escape svg tags in plan detail')
assert.ok(htmlMemo.includes('หนึ่งพันสองร้อยบาทถ้วน'), 'Includes Thai baht words')
assert.ok(htmlMemo.includes('นายวิชาการ'), 'Includes department head for บริหารวิชาการ')

// 7. Pagination check (>20 items splits into 2 estimate pages + 1 memo page = 3 sheets)
const manyItems = Array.from({ length: 25 }, (_, i) => ({
  item_id: `i-${i}`,
  name: `วัสดุ ${i + 1}`,
  qty: 1,
  unit: 'ชิ้น',
  unit_price: 100,
  total_amount: 100,
}))
const htmlMulti = docs.buildApprovalDocumentHtml({
  school: { id: 's1', name: 'โรงเรียนตัวอย่าง', address: '', director_name: 'ผอ.', logo_url: null },
  settings: {
    school_id: 's1', fiscal_year: '2569', planning_head: '', finance_name: '', purchasing_name: '',
    head_academic: '', head_general: '', head_budget: '', head_personnel: '', price_estimator_1: '', price_estimator_2: '',
  },
  project: {
    id: 'p1', school_id: 's1', fiscal_year: '2569', name: 'โครงการใหญ่', department_group: 'บริหารทั่วไป',
    budget: 10000, status: 'อนุมัติ', handler_user_id: null, handler_name: 'ครู', planned_date: null,
    created_by: null, created_at: '', updated_at: '',
  },
  approval: {
    id: 'a2', school_id: 's1', project_id: 'p1', wave: 1, approval_date: '2026-05-15',
    total_amount: 2500, items_snapshot: manyItems, with_plan: false, plan_detail: '',
    estimator_1: '', estimator_2: '', handler_name: 'ครู', request_id: null, created_by: null, created_at: '',
  },
})
const sheetMatches = htmlMulti.match(/<section class="sheet">/g) || []
assert.equal(sheetMatches.length, 3, '1 memo page + 2 paginated estimate pages for 25 items')

// 8. Migration SQL sanity check
const sql = fs.readFileSync('supabase/migrations/121_school_projects.sql', 'utf8')
for (const table of [
  'school_project_settings',
  'school_projects',
  'school_project_items',
  'school_project_approvals',
  'school_project_transactions',
]) {
  assert.ok(sql.includes(`create table if not exists public.${table}`), `Migration defines ${table}`)
  assert.ok(sql.includes(`alter table public.${table} enable row level security`), `Migration enables RLS on ${table}`)
}

console.log('PASS: projects domain logic, Thai baht words, Excel clipboard paste, ledger balances, RBAC, XSS-safe A4 documents, pagination, and SQL migration verified')
