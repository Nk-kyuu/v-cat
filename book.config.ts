/**
 * ตั้งค่าหนังสือ
 *
 * เปลี่ยนหนังสือ: แทนที่ไฟล์ public/book.pdf ด้วยไฟล์ใหม่ (ใช้ชื่อเดิม) แล้ว deploy
 * ถ้าชื่อหนังสือเปลี่ยนด้วย ให้แก้ title / description ด้านล่าง
 */
export interface BookConfig {
  /** ชื่อหนังสือ แสดงบนแถบด้านบนและแท็บของเบราว์เซอร์ */
  title: string
  /** คำอธิบายสั้น ๆ ใช้ในผลการค้นหาและตอนแชร์ลิงก์ */
  description: string
  /** ชื่อไฟล์ PDF ในโฟลเดอร์ public/ */
  pdf: string
  /** true = หน้าแรกเป็นปก แสดงเดี่ยว ๆ แล้วจึงเปิดเป็นคู่ (2–3, 4–5, …) */
  cover: boolean
  /**
   * URL ที่ใส่ใน QR Code — เว้นว่าง = ใช้ URL ของหน้าเว็บที่เปิดอยู่
   * ใส่ค่าเมื่ออยากให้ QR ชี้ไปที่โดเมนหลักเสมอ เช่น 'https://book.example.com/'
   */
  shareUrl: string
}

const config: BookConfig = {
  title: 'คู่มือแบบประเมิน VCAT',
  description:
    'แบบประเมิน Visual Cognitive Assessment Test (VCAT) ฉบับภาษาไทยสำหรับผู้ที่มีความพิการทางการได้ยิน',
  pdf: 'book.pdf',
  cover: true,
  shareUrl: '',
}

export default config
