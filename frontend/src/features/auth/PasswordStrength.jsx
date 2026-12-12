import { MIN_PASSWORD_LENGTH, SCORE_LABEL, passwordScore } from './passwordScore.js';

const TONE = ['', 'weak', 'fair', 'good', 'strong'];

/**
 * แถบความแข็งแรง 4 ขั้น + ข้อความ (ไม่สื่อด้วยสีอย่างเดียว) · ใช้เป็น hint ของช่องรหัสผ่าน จึงเป็น span ทั้งหมด
 * ใช้แนะนำเท่านั้น ไม่บล็อกการส่ง
 */
export function PasswordStrength({ value }) {
  const score = passwordScore(value);
  return (
    <span className={`pwmeter ${TONE[score]}`}>
      <span className="pwmeter-bars" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => <span key={step} className={step <= score ? 'on' : undefined} />)}
      </span>
      <span className="pwmeter-text">
        <span>อย่างน้อย {MIN_PASSWORD_LENGTH} ตัวอักษร</span>
        {score ? <span className="pwmeter-score">ความแข็งแรง: <b>{SCORE_LABEL[score]}</b></span> : null}
      </span>
    </span>
  );
}
