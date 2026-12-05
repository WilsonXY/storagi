import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const BASELINE = 'scripts/comment-baseline.json';
const SKIPPED = /\.(md|json|png|webp|woff2|ico|svg|txt)$|^LICENSE$/;
const REGEX_AFTER =
  /^([(,=:[!&|?{};+\-*%<>~^]|return|typeof|case|do|else|in|of|new|delete|void|throw|yield|await|)$/;
const DIRECTIVE = /^\/\/ @vitest-environment \w+$/m;
const ACTIONS_PIN = /^\s*-?\s*uses:\s*\S+@[0-9a-f]{40}\s+#\s*v[\w.]*\s*$/;

function skipQuoted(src, i, quote) {
  for (i++; i < src.length && src[i] !== quote; i++) if (src[i] === '\\') i++;
  return i + 1;
}

function skipRegex(src, i) {
  let inClass = false;
  for (i++; i < src.length && src[i] !== '\n'; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === '[') inClass = true;
    else if (src[i] === ']') inClass = false;
    else if (src[i] === '/' && !inClass) break;
  }
  i++;
  while (/\w/.test(src[i] ?? '')) i++;
  return i;
}

function scanScript(src, i, end, found, closeOnBrace) {
  let prev = '';
  let depth = 0;
  while (i < end) {
    const c = src[i];
    const next = src[i + 1];
    if (/\s/.test(c)) i++;
    else if (c === '/' && next === '/') {
      found.push(i);
      const eol = src.indexOf('\n', i);
      i = eol < 0 || eol > end ? end : eol;
    } else if (c === '/' && next === '*') {
      found.push(i);
      const close = src.indexOf('*/', i + 2);
      i = close < 0 ? end : close + 2;
    } else if (c === "'" || c === '"') {
      i = skipQuoted(src, i, c);
      prev = 'x';
    } else if (c === '`') {
      i++;
      while (i < end && src[i] !== '`') {
        if (src[i] === '\\') i += 2;
        else if (src[i] === '$' && src[i + 1] === '{')
          i = scanScript(src, i + 2, end, found, true);
        else i++;
      }
      i++;
      prev = 'x';
    } else if (c === '/' && REGEX_AFTER.test(prev)) {
      i = skipRegex(src, i);
      prev = 'x';
    } else if (/[\w$]/.test(c)) {
      const start = i;
      while (i < end && /[\w$]/.test(src[i])) i++;
      prev = src.slice(start, i);
    } else {
      if (c === '{') depth++;
      if (c === '}' && depth-- === 0 && closeOnBrace) return i + 1;
      prev = c;
      i++;
    }
  }
  return i;
}

function scanCss(src, i, end, found) {
  while (i < end) {
    if (src[i] === "'" || src[i] === '"') i = skipQuoted(src, i, src[i]);
    else if (src[i] === '/' && src[i + 1] === '*') {
      found.push(i);
      const close = src.indexOf('*/', i + 2);
      i = close < 0 ? end : close + 2;
    } else i++;
  }
}

function scanHtml(src, found) {
  const embedded = /<(script|style)\b[^>]*>([\s\S]*?)<\/\1>|<!--[\s\S]*?-->/g;
  for (const m of src.matchAll(embedded)) {
    if (!m[1]) found.push(m.index);
    else {
      const start = m.index + m[0].indexOf('>') + 1;
      const end = start + m[2].length;
      if (m[1] === 'script') scanScript(src, start, end, found, false);
      else scanCss(src, start, end, found);
    }
  }
}

function scanHash(src, found, trailing) {
  let quote = '';
  let lineStart = true;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\' && quote === '"') i++;
      else if (c === quote) quote = '';
    } else if (
      c === '#' &&
      (lineStart || (trailing && /[ \t]/.test(src[i - 1])))
    ) {
      const eol = src.indexOf('\n', i);
      const lineFrom = src.lastIndexOf('\n', i) + 1;
      const line = src.slice(lineFrom, eol < 0 ? src.length : eol);
      if (!(i === 0 && src[1] === '!') && !ACTIONS_PIN.test(line))
        found.push(i);
      i = (eol < 0 ? src.length : eol) - 1;
    } else if (trailing && (c === "'" || c === '"')) quote = c;
    if (c === '\n') lineStart = true;
    else if (!/[ \t]/.test(c)) lineStart = false;
  }
}

export function findComments(path, src) {
  const found = [];
  if (/\.(ts|tsx|js|mjs|cjs)$/.test(path))
    scanScript(src, 0, src.length, found, false);
  else if (path.endsWith('.css')) scanCss(src, 0, src.length, found);
  else if (path.endsWith('.html')) scanHtml(src, found);
  else {
    const shell =
      /\.sh$|^\.githooks\//.test(path) || /^#!.*\b(ba)?sh\b/.test(src);
    scanHash(src, found, shell || /\.ya?ml$|\.env/.test(path));
  }
  return found
    .filter(
      (at) => !src.startsWith(src.slice(at).match(DIRECTIVE)?.[0] ?? '\0', at),
    )
    .map((at) => src.slice(0, at).split('\n').length);
}

export function countAll(files, read) {
  const counts = {};
  for (const file of files) {
    if (SKIPPED.test(file)) continue;
    const lines = findComments(file, read(file));
    if (lines.length) counts[file] = lines;
  }
  return counts;
}

export function compare(found, baseline) {
  const errors = [];
  for (const [file, lines] of Object.entries(found)) {
    const allowed = baseline[file] ?? 0;
    if (lines.length > allowed)
      errors.push(
        `${file}: ${lines.length} comments, baseline ${allowed} (lines ${lines.join(', ')})`,
      );
  }
  for (const [file, allowed] of Object.entries(baseline)) {
    const now = found[file]?.length ?? 0;
    if (now < allowed)
      errors.push(
        `${file}: ${now} comments, baseline ${allowed}; run npm run lint:comments -- --update`,
      );
  }
  return errors;
}

export function lowered(found, baseline) {
  const next = {};
  for (const [file, allowed] of Object.entries(baseline)) {
    const now = Math.min(found[file]?.length ?? 0, allowed);
    if (now) next[file] = now;
  }
  return next;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
    .split('\0')
    .filter(Boolean);
  const found = countAll(files, (file) => readFileSync(file, 'utf8'));
  const baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
  if (process.argv.includes('--update')) {
    writeFileSync(
      BASELINE,
      `${JSON.stringify(lowered(found, baseline), null, 2)}\n`,
    );
  }
  const errors = compare(found, JSON.parse(readFileSync(BASELINE, 'utf8')));
  if (errors.length) {
    console.error(
      `Comments are banned; record decisions in docs/adr/ instead (see .claude/skills/delete-comment).\n${errors.join('\n')}`,
    );
    process.exit(1);
  }
}
