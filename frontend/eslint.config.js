import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';

export default [
  { ignores: ['dist', 'playwright-report', 'test-results'] },
  js.configs.recommended,
  reactHooks.configs.flat['recommended-latest'],
  reactRefresh.configs.vite,
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      // ESLint core ไม่รู้ว่า <Foo /> คือการใช้ตัวแปร จึงยกเว้นชื่อที่ขึ้นต้นตัวใหญ่
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_' }],
      // BOM (\uFEFF) ใน template ของไฟล์ CSV ตั้งใจใส่ให้ Excel อ่านภาษาไทยได้
      'no-irregular-whitespace': ['error', { skipTemplates: true }],
      // หนี้เทคนิคของโค้ดเดิม (ณ 2026-12-12): ตั้งเป็น warn ไว้ก่อน ห้ามเพิ่มจุดใหม่ และค่อยๆ แก้แล้วเปลี่ยนกลับเป็น error
      'react-refresh/only-export-components': 'warn',
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/immutability': 'warn',
      'no-useless-assignment': 'warn',
    },
  },
  {
    // main.jsx คือ entry ของ Vite: แก้ไฟล์นี้แล้วหน้าโหลดใหม่ทั้งหน้าเสมอ กฎ fast refresh จึงไม่มีผลกับไฟล์นี้
    // (routes และ providers อยู่ที่นี่ตามโครงที่ตกลงไว้ใน CLAUDE.md)
    files: ['src/main.jsx'],
    rules: { 'react-refresh/only-export-components': 'off' },
  },
  {
    files: ['*.config.js', 'e2e/**'],
    languageOptions: { globals: globals.node },
  },
];
