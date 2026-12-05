import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compare, findComments, lowered } from './check-comments.mjs';

test('finds line and block comments in scripts, not lookalikes in strings, templates or regexes', () => {
  const src = [
    `const url = "https://example.test"; // trailing`,
    'const t = `a // b ${x /* inner */} c`;',
    'const r = /\\/\\/[/*]/g.test(s) / 2;',
    '/* block',
    '   spans */',
    '// @vitest-environment node',
    'if (a) { b(); } // after brace',
  ].join('\n');
  assert.deepEqual(findComments('a.ts', src), [1, 2, 4, 7]);
});

test('finds CSS and HTML comments, including embedded scripts and styles', () => {
  assert.deepEqual(
    findComments('a.css', `a::after { content: "/* no */"; } /* yes */`),
    [1],
  );
  const html = `<!-- one -->\n<style>p { color: red; } /* two */</style>\n<script>let s = "<!-- no -->"; // three\n</script>`;
  assert.deepEqual(findComments('a.html', html), [1, 2, 3]);
});

test('shell comments skip shebangs, quotes and parameter lengths; units count whole lines only', () => {
  const sh = `#!/bin/sh\n# one\necho "# no" '# no' \${#x} # two\nurl=a#b\n`;
  assert.deepEqual(findComments('run.sh', sh), [2, 3]);
  assert.deepEqual(
    findComments('deploy/x.service', `# one\nExecStart=/bin/x # arg\n; two\n`),
    [1],
  );
});

test('Actions version pins are exempt', () => {
  const yml = `steps:\n  - uses: actions/checkout@${'a'.repeat(40)} # v6\n  # one\n`;
  assert.deepEqual(findComments('.github/workflows/x.yml', yml), [3]);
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
