# Supabase สำหรับ mBot2

Backend เลือก PostgreSQL เมื่อ DATABASE_URL มีค่า และใช้ SQLite เมื่อช่องนี้ว่าง
frontend ใช้ HTTP API และ session cookie ของแอปผ่าน backend เช่นเดิม

## การเชื่อมต่อ

1. ใน Supabase เปิดโปรเจกต์ mbot2-web แล้วเลือก Connect → Session pooler
2. ใส่ PostgreSQL connection string ใน backend/.env ด้วยชื่อ DATABASE_URL
3. แทนรหัสผ่านและ percent-encode อักขระพิเศษ เอาวงเล็บ placeholder ออก
4. ใช้ Session pooler พอร์ต 5432 เพื่อให้ search_path อยู่กับ connection
5. รัน npm ci ใน backend และ npm start จาก Ubuntu ที่ source ROS 2 แล้ว

PostgreSQL adapter ตรวจ TLS ด้วย Supabase CA ใน src/db/certs/supabase-ca.crt
.env และ connection string เป็นข้อมูลลับและต้องอยู่นอก Git

## Migration

ไฟล์ migration อยู่ใน backend/migrations/postgres/ ต้องรันครบทุกไฟล์ตามลำดับเลข

| ไฟล์ | เพิ่มอะไร |
|---|---|
| 001_mbot2_schema.sql | schema mbot2 และตารางหลักทั้งหมด |
| 002_mission_route_analytics.sql | ข้อมูลเส้นทางของภารกิจ |
| 003_route_origins.sql | จุดเริ่มของเส้นทาง |
| 004_google_login.sql | ล็อกอินด้วย Google |
| 005_email_signup.sql | สมัครด้วยรหัสยืนยันทางอีเมล |
| 006_daily_visits.sql | ตาราง daily_visits (ยอดคนเข้ารายวันของ dashboard) และ index ของ audit_log |
| 007_tour_done.sql | คอลัมน์ users.tour_done_at (จำว่าสมาชิกดูทัวร์คอนโซลแล้ว) |

วิธีรัน
1. เปิด Supabase Dashboard → โปรเจกต์ → SQL Editor
2. คัดลอกเนื้อหาไฟล์ที่ยังไม่ได้รันมาวาง แล้วกด Run ทีละไฟล์ตามลำดับเลข
3. เปิด backend ใหม่

ทุกไฟล์รันซ้ำได้โดยไม่พัง เพราะใช้ IF NOT EXISTS และไม่ลบข้อมูลเดิม
ตอนเริ่ม backend จะตรวจว่าฐานข้อมูลมีตารางและคอลัมน์ครบ ถ้าขาดจะหยุดพร้อมบอกชื่อไฟล์ migration ที่ต้องรัน
เช่น "ยังไม่มีตาราง daily_visits: ต้องรัน migration 006 ก่อน" เมื่อเจอข้อความนี้ให้รันไฟล์ที่ระบุ (และไฟล์ที่เลขมากกว่าที่ยังไม่ได้รัน)
migration ใหม่ทุกไฟล์ต้องเพิ่มลงตารางนี้ด้วย

## ตารางและบัญชี

โปรเจกต์ uyixggmwudfpssgxogah ใช้ schema mbot2 และทุกตารางเปิด RLS
ตารางอยู่ใน schema mbot2 จึงเลือก schema นี้ใน Supabase Table Editor

บัญชีใช้แฮชรหัสผ่านและ session ของแอป สร้างเจ้าของระบบในฐานข้อมูลที่ตั้งไว้ด้วย:

    npm run create-owner -- --email you@example.com --name "ชื่อของคุณ"

สคริปต์ถามรหัสผ่านทาง Terminal บัญชี Supabase Auth แยกจากบัญชีเว็บนี้

เลือกเริ่มฐานข้อมูลใหม่ตามคำขอของผู้ใช้ ข้อมูล SQLite เดิมไม่ได้ถูกนำเข้า
เมื่อเริ่ม backend ครั้งแรกจะสร้างโครงบทเรียน 13 บทในฐานข้อมูลใหม่

## สำรองข้อมูล

เมื่อใช้ PostgreSQL ระบบสำรองเป็น logical JSON snapshot พร้อม checksum
ไฟล์อยู่ในเครื่อง backend สามารถตรวจและกู้ผ่านหน้าแอดมินได้
audit, sessions, consent และรายการ backup ไม่ถูกแทนที่ระหว่างกู้
หาก session ปัจจุบันอ้างถึงผู้ใช้ที่ไม่มีใน snapshot ระบบปฏิเสธการกู้
เพื่อรักษาความสอดคล้องของข้อมูล

## ทดสอบ

    npm test

Integration test ใช้ schema ชั่วคราว ตั้ง MBOT2_TEST_DATABASE_URL สำหรับการทดสอบ
แล้วรัน node --test test/postgres.test.js เทสต์สร้างและลบเฉพาะ schema
ชื่อ mbot2_test_* ของรอบทดสอบ และไม่ใช้ข้อมูล SQLite เดิม

เอกสารอ้างอิง:
https://supabase.com/docs/guides/database/connecting-to-postgres
https://supabase.com/docs/guides/platform/ssl-enforcement
