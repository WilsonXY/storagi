import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  compare,
  findComments,
  listFiles,
  lowered,
} from './check-comments.mjs';

test('finds line and block comments in scripts, not lookalikes in strings, templates or regexes', () => {
  const src = [
    `const url = "https://example.test"; // trailing`,
    'const t = `a // b ${x /* inner */} c`;',
    'const r = /\\/\\/[/*]/g.test(s) / 2;',
    '/* block',
    '   spans */',
    '// @vitest-environment node',
    'if (a) { b(); } // after brace',
    "if (x) /'/.test(y); // after a condition",
    'y.return / 2; // after a property named like a keyword',
    'const a = 1; // @vitest-environment node',
    'a++ / 2; // after a postfix increment',
    'export default /https?:\\/\\//;',
    "for await (const x of y) /'/.test(x); // after for await",
  ].join('\n');
  assert.deepEqual(
    findComments('a.ts', src),
    [1, 2, 4, 6, 7, 8, 9, 10, 11, 13],
  );
  assert.deepEqual(
    findComments('b.ts', '// @vitest-environment node\nx(); // c'),
    [2],
  );
});

test('a quote left open in a shell script fails instead of hiding later comments; JSX is refused', () => {
  assert.throws(
    () => findComments('a.sh', "echo 'unfinished\nfoo # c\n"),
    /unclosed '/,
  );
  assert.throws(() => findComments('a.tsx', 'x'), /JSX is not supported/);
  assert.throws(
    () => findComments('b.sh', 'cat <<EOF\nx\n'),
    /heredoc EOF never ends/,
  );
  assert.deepEqual(
    findComments('c.sh', 'x=$((a << b))\ncat <<<word\n# three\nb\n'),
    [3],
  );
  assert.deepEqual(
    findComments('f.sh', 'cat <<123\n# body\n123\nx <<\nfoo # five\n'),
    [5],
  );
  assert.deepEqual(
    findComments('g.sh', 'cat <<EOF \\\n| grep x # two\n# body\nEOF\n'),
    [2],
  );
  assert.throws(() => findComments('d.sh', "x=$'open\n"), /unclosed \$'/);
  assert.deepEqual(
    findComments('e.sh', 'cat <<\\EOF\n# data\nEOF\necho \\\n# five\n'),
    [5],
  );
});

test('finds CSS and HTML comments, including embedded scripts and styles', () => {
  assert.deepEqual(
    findComments('a.css', `a::after { content: "/* no */"; } /* yes */`),
    [1],
  );
  const html = `<!-- one -->\n<style>p { color: red; } /* two */</style>\n<script>let s = "<!-- no -->"; // three\n</script>`;
  assert.deepEqual(findComments('a.html', html), [1, 2, 3]);
  assert.deepEqual(findComments('b.html', '<SCRIPT>// one</SCRIPT >'), [1]);
});

test('shell comments skip shebangs, quotes and parameter lengths; units count whole lines only', () => {
  const sh = `#!/bin/sh\n# one\necho "# no" '# no' \${#x} # two\nurl=a#b\n`;
  assert.deepEqual(findComments('run.sh', sh), [2, 3]);
  const heredoc = `cat <<EOF\n# data\nDon't\nEOF\ncat <<-'END'\n\t# data\n\tEND\necho \\' $'it\\'s' hi;# three\n`;
  assert.deepEqual(findComments('run.sh', heredoc), [8]);
  assert.deepEqual(
    findComments('deploy/x.service', `# one\nExecStart=/bin/x # arg\n; two\n`),
    [1, 3],
  );
  assert.deepEqual(
    findComments(
      'server/.env.example',
      `; one\nA=b # two\nB="x # y"\nC=c#four\n`,
    ),
    [1, 2, 4],
  );
  assert.deepEqual(
    findComments('x.yml', `name: Owner's check\nrun: x # two\n`),
    [2],
  );
});

test('Actions version pins are exempt', () => {
  const pin = `uses: actions/checkout@${'a'.repeat(40)}`;
  const yml = `steps:\n  - ${pin} # v6\n  # one\n  - ${pin} # v6 why\n`;
  assert.deepEqual(findComments('.github/workflows/x.yml', yml), [3, 4]);
});

test('the ratchet rejects growth and new files, and asks to lower a stale baseline', () => {
  const found = { 'a.ts': [1, 2], 'b.ts': [3], 'c.ts': [1] };
  const errors = compare(found, { 'a.ts': 1, 'b.ts': 2 });
  assert.equal(errors.length, 3);
  assert.match(errors[0], /^a\.ts: 2 comments, baseline 1/);
  assert.match(errors[1], /^c\.ts: 1 comments, baseline 0/);
  assert.match(errors[2], /^b\.ts: 1 comments, baseline 2; run/);
  assert.deepEqual(compare({ 'a.ts': [1] }, { 'a.ts': 1 }), []);
});

test('--update only lowers the baseline and drops files that reach zero', () => {
  assert.deepEqual(
    lowered(
      { 'a.ts': [1, 2, 3], 'b.ts': [1] },
      { 'a.ts': 2, 'b.ts': 4, 'c.ts': 1 },
    ),
    {
      'a.ts': 2,
      'b.ts': 1,
    },
  );
});

test('listFiles and CLI work without a .git directory, skipping node_modules and dist', () => {
  const dir = mkdtempSync(join(tmpdir(), 'storagi-check-comments-'));
  const script = fileURLToPath(
    new URL('./check-comments.mjs', import.meta.url),
  );
  try {
    mkdirSync(join(dir, 'scripts'), { recursive: true });
    mkdirSync(join(dir, 'server/src'), { recursive: true });
    mkdirSync(join(dir, 'server/node_modules/pkg'), { recursive: true });
    mkdirSync(join(dir, 'server/dist'), { recursive: true });
    writeFileSync(join(dir, 'scripts/comment-baseline.json'), '{}\n');
    writeFileSync(join(dir, 'server/src/app.ts'), 'export const ok = 1;\n');
    writeFileSync(
      join(dir, 'server/node_modules/pkg/index.js'),
      '// ignored dependency comment\n',
    );
    writeFileSync(
      join(dir, 'server/dist/app.js'),
      '// ignored build output comment\n',
    );
    assert.deepEqual(listFiles(dir), [
      'scripts/comment-baseline.json',
      'server/src/app.ts',
    ]);
    execFileSync(process.execPath, [script], { cwd: dir, stdio: 'pipe' });
    writeFileSync(
      join(dir, 'server/src/app.ts'),
      'export const ok = 1; // banned\n',
    );
    assert.throws(
      () =>
        execFileSync(process.execPath, [script], {
          cwd: dir,
          encoding: 'utf8',
          stdio: 'pipe',
        }),
      (err) => {
        assert.equal(err.status, 1);
        assert.match(
          err.stderr,
          /server\/src\/app\.ts: 1 comments, baseline 0/,
        );
        return true;
      },
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
