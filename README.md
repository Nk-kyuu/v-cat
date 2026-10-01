# คู่มือแบบประเมิน VCAT — Flipbook

เว็บอ่านหนังสือแบบพลิกหน้าจาก PDF ไฟล์เดียว เป็น static website (ไม่มี backend / database)
deploy ฟรีได้ทั้ง Cloudflare และ GitHub Pages

**เว็บออนไลน์อยู่ที่ https://v-cat.tinysteps.workers.dev** (Cloudflare)

```
public/book.pdf     ← ไฟล์หนังสือ (เปลี่ยนไฟล์นี้ไฟล์เดียว)
book.config.ts      ← ชื่อหนังสือ คำอธิบาย และ URL สำหรับ QR (ไม่บังคับ)
wrangler.jsonc      ← ตั้งค่า deploy ขึ้น Cloudflare
```

## 1. เปลี่ยนหนังสือ

1. วางไฟล์ PDF ใหม่ทับ `public/book.pdf` (ใช้ชื่อ `book.pdf` เหมือนเดิม)
2. ถ้าชื่อหนังสือเปลี่ยน ให้แก้ `title` และ `description` ใน `book.config.ts`
3. รัน `npm run deploy` — เว็บอัปเดตภายในไม่ถึงนาที (หรือ push ขึ้น GitHub ถ้าตั้ง deploy อัตโนมัติไว้ ดูข้อ 4)

- URL ของเว็บไม่เปลี่ยน QR Code เดิมจึงใช้ได้ต่อ เพราะ QR ชี้ไปที่หน้าเว็บ ไม่ได้ชี้ไปที่ไฟล์ PDF
- ผู้อ่านได้ไฟล์ใหม่ทันที (ระบบเติม `?v=…` ตามเนื้อหาไฟล์ให้ตอน build เบราว์เซอร์จึงไม่ใช้ไฟล์เก่าจาก cache)
- ถ้าไม่พบไฟล์หรือไฟล์เสีย หน้าเว็บจะแจ้งเป็นข้อความภาษาไทยที่เข้าใจง่าย
- ถ้า PDF มีบุ๊กมาร์ก จะมีแท็บ "สารบัญ" ในแผงภาพย่อให้อัตโนมัติ

## 2. รันบนเครื่อง

ต้องมี [Node.js](https://nodejs.org) 22 ขึ้นไป

```bash
npm install
npm run dev        # เปิด http://localhost:5173
```

## 3. Build

```bash
npm run build      # ได้โฟลเดอร์ dist/ พร้อมขึ้น static hosting ใดก็ได้
npm run preview    # ลองเปิดผลลัพธ์ที่ http://localhost:4173
npm run check      # ตรวจ TypeScript (ไม่บังคับ)
```

## 4. Deploy

### Cloudflare (ใช้อยู่ตอนนี้)

```bash
npm run deploy     # build แล้วอัปโหลดขึ้น Cloudflare ด้วย Wrangler
```

- ครั้งแรกบนเครื่องใหม่ให้รัน `npx wrangler login` ก่อน (เข้าสู่ระบบบัญชี Cloudflare ผ่านเบราว์เซอร์)
- ตั้งค่าอยู่ใน `wrangler.jsonc` — **อย่าเปลี่ยน `name`** (`v-cat`) เพราะเป็นส่วนหนึ่งของ URL ที่ QR Code ชี้อยู่
- ใช้ Cloudflare Workers (static assets) ซึ่งเป็นรุ่นใหม่ของ Cloudflare Pages · ฟรี
- (ไม่บังคับ) ให้ deploy อัตโนมัติทุกครั้งที่ push ขึ้น GitHub: Cloudflare Dashboard → **Workers & Pages → v-cat → Settings → Build → Connect** → เลือก repo แล้วตั้ง Build command เป็น `npm run build` และ Deploy command เป็น `npx wrangler deploy`

### GitHub Pages (ทางเลือก)

1. ใน repo: **Settings → Pages → Source: GitHub Actions**
2. push ขึ้น `main` → workflow `.github/workflows/deploy-github-pages.yml` จะ build และ deploy ให้
3. เว็บอยู่ที่ `https://<user>.github.io/<repo>/` เช่น `https://nk-kyuu.github.io/v-cat/`

ถ้าใช้ Cloudflare อย่างเดียว ไม่ต้องตั้งค่าอะไรเพิ่ม workflow นี้จะแค่ build เพื่อตรวจว่าไม่มี error และข้ามการ deploy ไปยัง GitHub Pages

## 5. ตั้ง Custom Domain

- **Cloudflare:** เพิ่มโดเมนเข้า Cloudflare ก่อน (ใช้ DNS ของ Cloudflare) จากนั้น **Workers & Pages → v-cat → Settings → Domains & Routes → Add → Custom domain** → ใส่โดเมน เช่น `book.example.com`
- **GitHub Pages:** **Settings → Pages → Custom domain** → ใส่โดเมน แล้วตั้ง DNS แบบ `CNAME` ไปที่ `<user>.github.io`

QR Code สร้างจาก URL ที่ผู้ใช้เปิดอยู่ ถ้าอยากให้ QR ชี้ไปที่โดเมนใหม่เสมอ (แม้เปิดจาก `.workers.dev`) ให้ใส่ใน `book.config.ts`

```ts
shareUrl: 'https://book.example.com/',
```

QR ที่พิมพ์ไปแล้วจากที่อยู่เดิม (`.workers.dev` / `.github.io`) ยังใช้ได้ ตราบใดที่ยังไม่ลบโปรเจกต์เดิม

## วิธีอ่าน

| ทำอะไร | วิธี |
| --- | --- |
| พลิกหน้า | ปุ่ม ‹ › · คลิกหรือลากมุมกระดาษ · ปัดซ้าย/ขวาบนมือถือ · ปุ่ม ← → บนคีย์บอร์ด |
| ไปหน้าที่ต้องการ | พิมพ์เลขหน้าในช่องเลขหน้าแล้วกด Enter · ภาพย่อทุกหน้า (ปุ่ม ⊞ หรือกด `T`) |
| ซูม | ปุ่ม + / − · จีบนิ้ว (pinch) · Ctrl + scroll · แตะสองครั้งในโหมดซูม · `Esc` ออก |
| เต็มจอ | ปุ่ม ⛶ หรือกด `F` (iPhone ไม่รองรับ จึงซ่อนปุ่มไว้) |
| QR Code | ปุ่ม **QR Code** มุมขวาบน → ดาวน์โหลดเป็น PNG ได้ |
| แชร์หน้าเฉพาะ | ลิงก์แบบ `…/#page=12` (รีเฟรชแล้วยังอยู่หน้าเดิม) |

- จอกว้างแสดงทีละ 2 หน้าเหมือนหนังสือจริง จอแคบหรือมือถือแนวตั้งแสดงทีละหน้า
- เครื่องที่ตั้งค่า "ลดการเคลื่อนไหว" จะเปลี่ยนหน้าทันทีโดยไม่มีแอนิเมชัน ส่วนเครื่องที่แอนิเมชันกระตุกจะถูกลดเอฟเฟกต์ลงเอง
- เบราว์เซอร์ที่ไม่รองรับเอฟเฟกต์พลิกหน้าจะใช้โหมดเลื่อนอ่านแทน (ลองเปิดเองได้ที่ `…/?view=scroll`)

## เทคโนโลยีที่ใช้

[Vite](https://vite.dev) + TypeScript · [PDF.js](https://mozilla.github.io/pdf.js/) แสดงผล PDF ·
[StPageFlip](https://github.com/Nodlik/StPageFlip) เอฟเฟกต์พลิกหน้า · [qrcode](https://github.com/soldair/node-qrcode) ·
ฟอนต์ IBM Plex Sans Thai (ทั้งหมดเป็น open source)
