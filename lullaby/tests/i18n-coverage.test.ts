// ЭТАП 10 (UX 2.0): контроль покрытия переводов.
// translate() при отсутствии перевода отдаёт RU-ключ — для uk/en это UX-дефект.
// Тест сканирует литералы t('…') в UI-исходниках и требует перевод en+uk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { translations } from '../lib/i18n';

const ROOT = path.join(__dirname, '..', '..');
const SCAN_DIRS = ['components', 'app'];
const SKIP_DIRS = new Set(['node_modules', '.next', 'api']);

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (!SKIP_DIRS.has(name)) out.push(...sourceFiles(full));
    } else if (/\.(tsx|ts)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

function literalsOf(src: string): Set<string> {
  const found = new Set<string>();
  // t('…') / t("…") — только статические литералы
  const re = /\bt\(\s*(['"])((?:[^'"\\]|\\.)*)\1\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src))) {
    const raw = m[2];
    if (!raw || raw.includes('${')) continue;
    found.add(raw.replace(/\\'/g, "'").replace(/\\"/g, '"'));
  }
  return found;
}

test('i18n: каждый статический литерал t() в UI имеет переводы en и uk', () => {
  const files = SCAN_DIRS.flatMap((d) => sourceFiles(path.join(ROOT, d)));
  assert.ok(files.length >= 5, `ожидалось найти UI-файлы, найдено ${files.length}`);
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const f of files) {
    const src = readFileSync(f, 'utf8');
    for (const lit of literalsOf(src)) {
      if (seen.has(lit)) continue;
      seen.add(lit);
      const tr = translations[lit];
      if (!tr) {
        missing.push(`${path.relative(ROOT, f)}: НЕТ В СЛОВАРЕ → ${JSON.stringify(lit)}`);
      } else if (!tr[0] || !tr[1]) {
        missing.push(`${path.relative(ROOT, f)}: ПУСТОЙ ПЕРЕВОД → ${JSON.stringify(lit)}`);
      }
    }
  }
  assert.deepEqual(missing, [], `переводы отсутствуют:\n${missing.join('\n')}`);
});

test('i18n: словарь без пустых значений', () => {
  const bad = Object.entries(translations)
    .filter(([, v]) => !v || !v[0] || !v[1])
    .map(([k]) => k);
  assert.deepEqual(bad, []);
});
