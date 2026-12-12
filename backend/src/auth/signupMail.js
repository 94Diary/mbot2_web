// The two sign-up emails (docs/api.md "อีเมลที่ส่ง"). Plain Thai text + matching html, no links.

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (ch) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[ch]);
// The site title comes from the admin settings; keep it on one header line.
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

function toHtml(paragraphs) {
  return paragraphs.map((lines) => `<p>${lines.map(escapeHtml).join('<br>')}</p>`).join('\n');
}

export function codeMail({ site, code }) {
  const name = oneLine(site);
  const paragraphs = [
    [`รหัสยืนยันของคุณคือ ${code}`],
    [
      'ใส่รหัสนี้ในหน้าสมัครสมาชิก รหัสใช้ได้ 10 นาที',
      `ถ้าคุณไม่ได้สมัครสมาชิก ${name} ไม่ต้องทำอะไร อีเมลนี้จะไม่มีผลกับคุณ`,
      'ห้ามบอกรหัสนี้กับใคร ทีมงานจะไม่ขอรหัสนี้จากคุณ',
    ],
  ];
  return {
    subject: `รหัสยืนยันการสมัครสมาชิก ${name}`,
    text: paragraphs.map((lines) => lines.join('\n')).join('\n\n'),
    html: toHtml(paragraphs),
  };
}

export function existingAccountMail({ site }) {
  const name = oneLine(site);
  const lines = [
    `มีการขอสมัครสมาชิกด้วยอีเมลนี้ แต่อีเมลนี้มีบัญชีใน ${name} อยู่แล้ว`,
    'เข้าสู่ระบบได้ที่หน้าเข้าสู่ระบบของเว็บ ด้วยวิธีที่ใช้ตอนสมัคร (Google หรืออีเมลและรหัสผ่าน)',
    'ถ้าคุณไม่ได้ทำรายการนี้ ไม่ต้องทำอะไร บัญชีของคุณยังปลอดภัย',
  ];
  return { subject: `มีคนขอสมัครสมาชิก ${name} ด้วยอีเมลของคุณ`, text: lines.join('\n'), html: toHtml([lines]) };
}
