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

## ตารางและบัญชี

โปรเจกต์ uyixggmwudfpssgxogah มี schema mbot2 และตาราง 20 ตารางจาก
backend/migrations/postgres/001_mbot2_schema.sql ถึง 003_route_origins.sql แล้ว ทุกตารางเปิด RLS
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
