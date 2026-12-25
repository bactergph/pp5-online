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
      if (name === '@/lib/roles') {
        return { ensureThaiNamePrefixJoined: s => s }
      }
      return require(name)
    },
  })
  return exports
}

const kg = loadTs('lib/kindergarten.ts')
const kgReport = loadTs('lib/kindergarten-report.ts')
const schoolPath = loadTs('lib/school-path.ts')
const eduType = loadTs('lib/school-education-type.ts')

// 1. Reserved path guard
assert.equal(schoolPath.isReservedSchoolPathSegment('kindergarten'), true)
assert.equal(schoolPath.isSchoolCodeSegment('kindergarten'), false)

// 2. Education type filtering
const sampleMenu = [
  { href: '/kindergarten', label: 'งานวัดผลอนุบาล', children: [{ href: '/kindergarten/evaluation', label: 'ประเมิน' }] },
  { href: '/scores', label: 'คะแนน' },
]
assert.equal(eduType.filterSchoolMenu(sampleMenu, 'primary').length, 2)
assert.equal(eduType.filterSchoolMenu(sampleMenu, 'secondary').length, 1)

// 3. Standards & level calculation
assert.equal(kg.KINDERGARTEN_DOMAINS.length, 4)
assert.equal(kg.KINDERGARTEN_STANDARDS.length, 12)
assert.equal(kg.isKindergartenClassLevel('อ.1'), true)
assert.equal(kg.isKindergartenClassLevel('อนุบาล 3'), true)
assert.equal(kg.isKindergartenClassLevel('ป.1'), false)
assert.equal(kg.isKindergartenClassLevel('ม.2'), false)

const fullGood = Object.fromEntries(kg.KINDERGARTEN_STANDARD_KEYS.map(k => [k, 3]))
const sumGood = kg.summarizeKindergartenStudent(fullGood)
assert.equal(sumGood.isComplete, true)
assert.equal(sumGood.overallLevel, 3)
assert.equal(sumGood.overallLabel, 'ดี')

const mixedScores = kg.normalizeKindergartenScores({ s1: 2, s2: 2, s3: 1, s4: 99 })
assert.equal(mixedScores.s4, null)
const sumMixed = kg.summarizeKindergartenStudent(mixedScores)
assert.equal(sumMixed.answeredCount, 3)
assert.equal(sumMixed.overallLevel, 2)
assert.equal(sumMixed.overallLabel, 'พอใช้')

// 4. XSS-safe A4 report builder
const html = kgReport.buildKindergartenReportHtml({
  school: {
    name: 'โรงเรียนวัดคลองสวน (พรหมอุทิศวิทยาคาร)',
    director_name: 'นางกฤติยา เกษแก้ว',
    vice_director_name: 'นางสาวเกศกนก ภาวศุทธิภัทร',
  },
  yearBe: 2569,
  classroom: { level: 'อ.2', room: 1, homeroomTeachers: ['นางสาวสมใจ ใจดี'] },
  termMode: 0,
  students: [
    { id: 'st1', student_number: 1, student_code: '6901', prefix: 'เด็กชาย', first_name: '<script>x</script>ต้นกล้า', last_name: 'รักเรียน' },
  ],
  term1Records: new Map([
    ['st1', { student_id: 'st1', term: 1, scores: fullGood, weight_kg: 16.5, height_cm: 102, days_present: 95, days_total: 100, teacher_note: '<img src=x onerror=alert(1)>ร่าเริง' }],
  ]),
  term2Records: new Map(),
})
assert.ok(!html.includes('<script>x</script>'), 'Escapes script tags in student name')
assert.ok(!html.includes('<img src=x onerror='), 'Escapes img tags in teacher note')
assert.ok(!html.includes('โรงเรียนโรงเรียน'), 'Avoids duplicate โรงเรียน prefix')
assert.ok(html.includes('นางสาวเกศกนก ภาวศุทธิภัทร'), 'Includes vice director signature')
assert.ok(html.includes('ความเห็นผู้ปกครอง'), 'Includes parent comment section')

// 5. SQL migration sanity check
const sql = fs.readFileSync('supabase/migrations/122_kindergarten_evaluations.sql', 'utf8')
assert.ok(sql.includes('create table if not exists public.kindergarten_evaluations'))
assert.ok(sql.includes('alter table public.kindergarten_evaluations enable row level security'))

console.log('PASS: kindergarten standards, scoring, XSS-safe A4 report, education filtering, reserved route, and SQL migration verified')
