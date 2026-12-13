import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const BASELINE = 'scripts/comment-baseline.json';
const SKIPPED = /\.(md|json|png|webp|woff2|ico|svg|txt)$|^LICENSE$/;
const SKIPPED_DIRS = new Set(['.git', 'node_modules', 'dist']);
const REGEX_AFTER =
  /^([(,=:[!&|?{};+\-*%<>~^]|return|typeof|case|default|do|else|in|of|new|delete|void|throw|yield|await|)$/;
const DIRECTIVE = /^\/\/ @vitest-environment \w+$/;
const ACTIONS_PIN = /^\s*-?\s*uses:\s*\S+@[0-9a-f]{40} # v\d+(\.\d+)*$/;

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
  const parens = [];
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
      const word = src.slice(start, i);
      if (prev === '.') prev = 'x';
      else if (prev !== 'for' || word !== 'await') prev = word;
    } else if ((c === '+' || c === '-') && next === c) {
      i += 2;
      prev = 'x';
    } else {
      if (c === '(') parens.push(prev);
      if (c === ')' && /^(if|while|for|with)$/.test(parens.pop())) {
        prev = ';';
        i++;
        continue;
      }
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
  const embedded =
    /<(script|style)\b[^>]*>([\s\S]*?)<\/\1\s*>|<!--[\s\S]*?-->/gi;
  for (const m of src.matchAll(embedded)) {
    if (!m[1]) found.push(m.index);
    else {
      const start = m.index + m[0].indexOf('>') + 1;
      const end = start + m[2].length;
      if (m[1].toLowerCase() === 'script')
        scanScript(src, start, end, found, false);
      else scanCss(src, start, end, found);
    }
  }
}

function heredocEnd(path, src, i, [, strip, , word]) {
  for (let p = i + 1; p <= src.length;) {
    const eol = src.indexOf('\n', p) < 0 ? src.length : src.indexOf('\n', p);
    const line = src.slice(p, eol);
    if ((strip ? line.replace(/^\t+/, '') : line) === word) return eol - 1;
    p = eol + 1;
  }
  throw new Error(
    `${path}: heredoc ${word} never ends; cannot count its comments`,
  );
}

function scanHash(path, src, found, mode) {
  const shell = mode === 'shell';
  const quoted = shell || mode === 'env';
  const marks = mode === 'unit' || mode === 'env' ? '#;' : '#';
  const after = { shell: /[ \t;&|()]/, yaml: /[ \t]/, env: /./ }[mode];
  let quote = '';
  let lineStart = true;
  let heredoc = null;
  let arithmetic = 0;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === '\\' && quote !== "'") i++;
      else if (c === (quote === '$' ? "'" : quote)) quote = '';
    } else if (
      marks.includes(c) &&
      (lineStart || (c === '#' && after?.test(src[i - 1])))
    ) {
      const eol = src.indexOf('\n', i) < 0 ? src.length : src.indexOf('\n', i);
      const line = src.slice(src.lastIndexOf('\n', i) + 1, eol);
      const pin = mode === 'yaml' && ACTIONS_PIN.test(line);
      if (!(i === 0 && src[1] === '!') && !pin) found.push(i);
      i = eol - 1;
      continue;
    } else if (shell && c === '\\') {
      if (src[i + 1] !== '\n' || heredoc) i++;
    } else if (shell && c === '$' && src[i + 1] === "'") ((quote = '$'), i++);
    else if (quoted && (c === "'" || c === '"')) quote = c;
    else if (shell && src.startsWith('((', i)) (arithmetic++, i++);
    else if (shell && arithmetic && src.startsWith('))', i))
      (arithmetic--, i++);
    else if (
      shell &&
      !arithmetic &&
      src.startsWith('<<', i) &&
      !/[<]/.test(src[i - 1] + src[i + 2])
    ) {
      heredoc =
        /^<<(-?)[ \t]*(?:\\|(['"]?))([\w.-]+)\2/.exec(src.slice(i)) ?? heredoc;
    }
    if (c === '\n' && heredoc) {
      i = heredocEnd(path, src, i, heredoc);
      heredoc = null;
    }
    if (c === '\n') lineStart = true;
    else if (!/[ \t]/.test(c)) lineStart = false;
  }
  if (quote)
    throw new Error(
      `${path}: unclosed ${quote === '$' ? "$'" : quote}; cannot count its comments`,
    );
}

export function findComments(path, src) {
  const found = [];
  if (/\.(jsx|tsx)$/.test(path))
    throw new Error(
      `${path}: JSX is not supported; extend scripts/check-comments.mjs`,
    );
  if (/\.(ts|js|mjs|cjs)$/.test(path))
    scanScript(src, 0, src.length, found, false);
  else if (path.endsWith('.css')) scanCss(src, 0, src.length, found);
  else if (path.endsWith('.html')) scanHtml(src, found);
  else if (/\.sh$|^\.githooks\//.test(path) || /^#!.*\b(ba)?sh\b/.test(src))
    scanHash(path, src, found, 'shell');
  else if (/\.ya?ml$/.test(path)) scanHash(path, src, found, 'yaml');
  else if (/\.(service|timer|socket|mount|path)$/.test(path))
    scanHash(path, src, found, 'unit');
  else if (/(^|\/)\.env/.test(path)) scanHash(path, src, found, 'env');
  else scanHash(path, src, found, 'line');
  return found
    .filter((at) => at !== 0 || !DIRECTIVE.test(src.split('\n', 1)[0]))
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

function walkFiles(dir, prefix, out) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name))
        walkFiles(join(dir, entry.name), rel, out);
    } else if (entry.isFile()) {
      out.push(rel);
    }
  }
}

export function listFiles(root = '.') {
  if (existsSync(join(root, '.git')))
    return execFileSync('git', ['ls-files', '-z'], {
      cwd: root,
      encoding: 'utf8',
    })
      .split('\0')
      .filter(Boolean);
  const files = [];
  walkFiles(root, '', files);
  return files.sort();
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const files = listFiles();
  const found = countAll(files, (file) => readFileSync(file, 'utf8'));
  let baseline = JSON.parse(readFileSync(BASELINE, 'utf8'));
  if (process.argv.includes('--update')) {
    baseline = lowered(found, baseline);
    writeFileSync(BASELINE, `${JSON.stringify(baseline, null, 2)}\n`);
  }
  const errors = compare(found, baseline);
  if (errors.length) {
    console.error(
      `Comments are banned; record decisions in docs/adr/ instead (see .claude/skills/delete-comment).\n${errors.join('\n')}`,
    );
    process.exit(1);
  }
}
