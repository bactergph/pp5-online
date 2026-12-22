import type {MemberPackage} from './membership'
export const MEMBERSHIP_PRICES={free:0,pro:499,pro_plus:799} as const
export const SCHOOL_PRICE_PER_STUDENT=10
export const SCHOOL_MINIMUM_PRICE=990
export const MAX_BILLING_STUDENTS=1000000
export function schoolAnnualQuote(count:number){
  return Number.isInteger(count)&&count>=1&&count<=MAX_BILLING_STUDENTS?{students:count,annualPrice:Math.max(SCHOOL_MINIMUM_PRICE,count*SCHOOL_PRICE_PER_STUDENT)}:null
}
export function membershipAnnualPrice(packageName:MemberPackage,students?:number|null){return packageName==='school'?schoolAnnualQuote(students??0)?.annualPrice??null:MEMBERSHIP_PRICES[packageName]}
export const membershipFeatures=[
  {title:'ตารางเรียนและตารางสอน',detail:'จัดอัตโนมัติ ล็อกคาบครู กำหนดคาบว่าง คาบคู่ กิจกรรม และสถานที่สอน',access:'all'},
  {title:'งานจัดตารางประจำวัน',detail:'จัดตารางสอนแทน ตรวจคาบชน สรุปภาระสอน และพิมพ์ตาราง PDF',access:'all'},
  {title:'คะแนนและผลการเรียน',detail:'กำหนดสัดส่วนและบันทึกคะแนนพร้อมสรุปผลการเรียนได้ครบทุกวิชาในห้องของคุณ',access:'paid'},
  {title:'เวลาเรียนและการประเมิน',detail:'เวลาเรียนรายวิชา · ประเมินกิจกรรม คุณลักษณะ และการอ่าน คิดวิเคราะห์ เขียนของห้องประจำชั้นที่เลือก',access:'paid'},
  {title:'เอกสาร ปพ.5 / ปพ.6',detail:'จัดทำรายงานรายวิชาและนักเรียน พร้อมตราโรงเรียนและช่องลงนาม ส่งออก PDF',access:'paid'},
  {title:'ธุรการชั้นเรียน',detail:'เลือกห้องประจำชั้นของตน: Pro 1 ห้อง / Pro Plus 3 ห้อง สำหรับการมาเรียน สุขภาพ นม อาหาร และออม ตามประเภทโรงเรียน',access:'paid'},
  {title:'นำเข้าและส่งออกข้อมูล',detail:'นำเข้าตารางในเมนูที่รองรับ ส่งออกคะแนน Excel และ CSV สำหรับ SchoolMIS (Free นำเข้าครู/วิชาและพิมพ์ตาราง)',access:'all'},
  {title:'ตัวช่วยส่งคะแนนเข้า SGS',detail:'เลือกคะแนนจากจารย์เสก เติมทั้งชุดด้วยส่วนขยาย Chrome แล้วบันทึกใน SGS · ทดลองใช้งาน ยังอยู่ระหว่างยืนยันกับ SGS จริง',access:'paid',experimental:true},
  {title:'ทำงานร่วมกันทั้งโรงเรียน',detail:'ครู วิชาการ และผู้บริหารใช้บัญชีแยกกัน ข้อมูลโรงเรียนร่วมกัน เสนอ ตรวจ และลงนามตามบทบาท',access:'school'},
] as const
export function personalMembershipOffers(teacherLimit:number){return [
  {id:'free',name:'Free',tagline:'จัดตารางได้ด้วยตัวเอง',description:'สำหรับเริ่มจัดตารางเรียนและตารางสอนบนอุปกรณ์ของคุณ',price:0,points:[`ครูสูงสุด ${teacherLimit} คน · 1 บัญชี`,'จัดตารางอัตโนมัติ ล็อกคาบ คาบคู่ กิจกรรมและสถานที่','สอนแทน ตรวจคาบชน สรุปภาระสอน','วางครูและรายวิชาจาก Excel พิมพ์ตาราง PDF','ข้อมูลอยู่ในเครื่อง ดาวน์โหลดไฟล์สำรองได้','มีโฆษณา · ไม่มีเมนูคะแนนและ ปพ.5/ปพ.6']},
  {id:'pro',name:'Pro',tagline:'งานสอน 20 ห้อง · ประจำชั้น 1 ห้อง',description:'ครูหนึ่งคนทำงานคะแนน ปพ.5/ปพ.6 และงานประจำชั้นของห้องที่เลือกแบบส่วนตัว',price:499,points:['ห้องเรียนสูงสุด 20 ห้อง · 1 บัญชีส่วนตัว (ไม่สร้างรหัสครูอื่น)','งานประจำชั้น 1 ห้อง: เช็กชื่อ สุขภาพ และธุรการ','กำหนดสัดส่วน บันทึกคะแนน และเวลาเรียนได้ทุกวิชาในห้องของคุณ','ปพ.5 รายวิชา · ปพ.6 ห้องประจำชั้นครบทุกวิชา','จัดตารางเรียน/สอน กิจกรรมและสถานที่ ไม่จำกัดรายชื่อครูในตาราง','ข้อมูลออนไลน์ · ไม่มีโฆษณา','ตัวช่วยส่งคะแนนเข้า SGS · ทดลองใช้งาน']},
  {id:'pro_plus',name:'Pro Plus',tagline:'งานสอน 50 ห้อง · ประจำชั้น 3 ห้อง',description:'ครูหนึ่งคนที่สอนหลายห้อง หรือรับผิดชอบงานประจำชั้นหลายห้องแบบส่วนตัว',price:799,points:['ห้องเรียนสูงสุด 50 ห้อง · 1 บัญชีส่วนตัว (ไม่สร้างรหัสครูอื่น)','งานประจำชั้นสูงสุด 3 ห้อง: เช็กชื่อ สุขภาพ และธุรการ','กำหนดสัดส่วน บันทึกคะแนน และเวลาเรียนได้ทุกวิชาในห้องของคุณ','ปพ.5 รายวิชา · ปพ.6 ของห้องประจำชั้นที่เลือกครบทุกวิชา','ได้ทุกฟังก์ชันงานส่วนตัวของ Pro · ไม่จำกัดรายชื่อครูในตาราง','ข้อมูลออนไลน์ · ไม่มีโฆษณา','ตัวช่วยส่งคะแนนเข้า SGS · ทดลองใช้งาน']},
] as const}
