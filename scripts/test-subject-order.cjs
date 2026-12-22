const assert = require('node:assert/strict')
const loadPureTs = require('./helpers/load-pure-ts.cjs')

const { sortSubjectsByMoeCurriculum, parseSubjectCode } = loadPureTs('lib/subject-order.ts')

// 1. Exact scrambled subjects from user's ป.4 screenshot (Photo 1 & Photo 2)
const p4Scrambled = [
  { code: 'ว14101', name: 'วิทยาศาสตร์และเทคโนโลยี', subject_group: 'วิทยาศาสตร์และเทคโนโลยี', type: 'พื้นฐาน' },
  { code: 'ง14101', name: 'การงานอาชีพ', subject_group: 'การงานอาชีพ', type: 'พื้นฐาน' },
  { code: 'ท14101', name: 'ภาษาไทย', subject_group: 'ภาษาไทย', type: 'พื้นฐาน' },
  { code: 'ค14101', name: 'คณิตศาสตร์', subject_group: 'คณิตศาสตร์', type: 'พื้นฐาน' },
  { code: 'ส14102', name: 'ประวัติศาสตร์', subject_group: 'สังคมศึกษา ศาสนา และวัฒนธรรม', type: 'พื้นฐาน' },
  { code: 'ส14101', name: 'สังคมศึกษา ศาสนาและวัฒนธรรม', subject_group: 'สังคมศึกษา ศาสนา และวัฒนธรรม', type: 'พื้นฐาน' },
  { code: 'พ14101', name: 'สุขศึกษาและพลศึกษา', subject_group: 'สุขศึกษาและพลศึกษา', type: 'พื้นฐาน' },
  { code: 'อ14101', name: 'ภาษาอังกฤษ', subject_group: 'ภาษาต่างประเทศ', type: 'พื้นฐาน' },
  { code: 'จ14201', name: 'ภาษาจีนเพื่อการสื่อสารเบื้องต้น', subject_group: 'ภาษาต่างประเทศ', type: 'เพิ่มเติม' },
  { code: 'อ14201', name: 'ภาษาอังกฤษเพื่อการสื่อสาร 4', subject_group: 'ภาษาต่างประเทศ', type: 'เพิ่มเติม' },
  { code: 'ง14201', name: 'อินเทอร์เน็ตและการสืบค้น', subject_group: 'การงานอาชีพ', type: 'เพิ่มเติม' },
  { code: 'ศ14101', name: 'ศิลปะ', subject_group: 'ศิลปะ', type: 'พื้นฐาน' },
]

const p4Sorted = sortSubjectsByMoeCurriculum(p4Scrambled, s => s, 'ป.4')
assert.deepEqual(
  p4Sorted.map(s => s.code),
  [
    // หมวด 1: รายวิชาพื้นฐาน (หลักที่ 4 = 1) ตาม 8 กลุ่มสาระ ท → ค → ว → ส → พ → ศ → ง → อ
    'ท14101',
    'ค14101',
    'ว14101',
    'ส14101',
    'ส14102',
    'พ14101',
    'ศ14101',
    'ง14101',
    'อ14101',
    // หมวด 2: รายวิชาเพิ่มเติม (หลักที่ 4 = 2) ตาม 8 กลุ่มสาระ ง → อ → จ
    'ง14201',
    'อ14201',
    'จ14201',
  ],
  'ป.4 subjects must sort strictly by MOE 2551 category → 8 learning areas → sequence',
)

// 2. High school (ม.4): current year (หลักที่ 3 = 1) before unspecified year (หลักที่ 3 = 0), then seq 01 < 21 < 41
const m4Scrambled = [
  { code: 'ว30221', name: 'เคมี 1', subject_group: 'วิทยาศาสตร์และเทคโนโลยี', type: 'เพิ่มเติม' },
  { code: 'ว30201', name: 'ฟิสิกส์ 1', subject_group: 'วิทยาศาสตร์และเทคโนโลยี', type: 'เพิ่มเติม' },
  { code: 'ว31201', name: 'วิทยาการคำนวณเพิ่มเติม', subject_group: 'วิทยาศาสตร์และเทคโนโลยี', type: 'เพิ่มเติม' },
  { code: 'ญ30201', name: 'ภาษาญี่ปุ่น 1', subject_group: 'ภาษาต่างประเทศ', type: 'เพิ่มเติม' },
  { code: 'จ30201', name: 'ภาษาจีน 1', subject_group: 'ภาษาต่างประเทศ', type: 'เพิ่มเติม' },
  { code: 'อ31201', name: 'ภาษาอังกฤษอ่านเขียน 1', subject_group: 'ภาษาต่างประเทศ', type: 'เพิ่มเติม' },
  { code: 'ว31101', name: 'วิทยาศาสตร์กายภาพ', subject_group: 'วิทยาศาสตร์และเทคโนโลยี', type: 'พื้นฐาน' },
  { code: 'ท31101', name: 'ภาษาไทย 1', subject_group: 'ภาษาไทย', type: 'พื้นฐาน' },
  { code: 'ค30201', name: 'คณิตศาสตร์เพิ่มเติม 1', subject_group: 'คณิตศาสตร์', type: 'เพิ่มเติม' },
  { code: 'ค31101', name: 'คณิตศาสตร์ 1', subject_group: 'คณิตศาสตร์', type: 'พื้นฐาน' },
]

const m4Sorted = sortSubjectsByMoeCurriculum(m4Scrambled, s => s, 'ม.4')
assert.deepEqual(
  m4Sorted.map(s => s.code),
  [
    'ท31101',
    'ค31101',
    'ว31101',
    'ค30201',
    'ว31201', // ปีที่เรียน 1 (ม.4) ขึ้นก่อนปี 0 (ไม่กำหนดปี)
    'ว30201', // ฟิสิกส์ 01
    'ว30221', // เคมี 21
    'อ31201', // อังกฤษ (อ) มาก่อน จีน (จ) และ ญี่ปุ่น (ญ)
    'จ30201',
    'ญ30201',
  ],
  'ม.4 subjects must prioritize current grade year before year 0 and order 5-6 digits numerically',
)

// 3. Even if subject_group text is wrong/missing, 6-digit code letter and digit 4 still sort accurately
const missingMeta = [
  { code: 'อ11201', name: 'อังกฤษเพิ่มเติม', subject_group: '', type: '' },
  { code: 'ท11101', name: 'ภาษาไทย', subject_group: '', type: '' },
  { code: 'ง11201', name: 'คอมพิวเตอร์', subject_group: '', type: '' },
  { code: 'ส11102', name: 'ประวัติศาสตร์', subject_group: '', type: '' },
  { code: 'ส11101', name: 'สังคมศึกษา', subject_group: '', type: '' },
]
assert.deepEqual(
  sortSubjectsByMoeCurriculum(missingMeta, s => s, 'ป.1').map(s => s.code),
  ['ท11101', 'ส11101', 'ส11102', 'ง11201', 'อ11201'],
)

// 4. Thai numerals and spaces in subject code
const parsedThai = parseSubjectCode('ส ๑๔๑๐๒')
assert.equal(parsedThai.letter, 'ส')
assert.equal(parsedThai.levelDigit, 1)
assert.equal(parsedThai.yearDigit, 4)
assert.equal(parsedThai.typeDigit, 1)
assert.equal(parsedThai.sequence, 2)

// 5. Fallback for non-standard subject codes using subject_group and type
const fallbackSubjects = [
  { code: 'EXTRA-1', name: 'เพิ่มเติมศิลปะ', subject_group: 'ศิลปะ', type: 'เพิ่มเติม' },
  { code: 'CORE-2', name: 'คณิต', subject_group: 'คณิตศาสตร์', type: 'พื้นฐาน' },
  { code: 'CORE-1', name: 'ไทย', subject_group: 'ภาษาไทย', type: 'พื้นฐาน' },
]
assert.deepEqual(
  sortSubjectsByMoeCurriculum(fallbackSubjects, s => s).map(s => s.code),
  ['CORE-1', 'CORE-2', 'EXTRA-1'],
)

console.log('PASS: MOE 2551 subject ordering (basic/extra category, 8 learning areas, current year before 0, 5-6 digit sequence, Thai numerals, metadata fallback)')
