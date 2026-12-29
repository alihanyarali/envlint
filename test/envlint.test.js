import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { toGitHubSummary } from '../src/github-summary.js';
import {
  parseEnv,
  checkEnvParity,
  generateEnvExample,
  scanContentForSecrets,
  scanDirectoryForSecrets,
  runEnvlint,
  maskSecret,
  toSarif,
} from '../src/index.js';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'envlint-test-'));
}

test('parseEnv parses keys, comments, quotes, export prefix, and duplicates', () => {
  const input = [
    '# comment',
    'PORT=3000',
    'export HOST="localhost"',
    "MODE='prod'",
    'INLINE=value # inline comment',
    'PORT=4000',
  ].join('\n');

  const { entries, duplicates } = parseEnv(input);
  assert.equal(entries.length, 5);
  assert.equal(entries[1].key, 'HOST');
  assert.equal(entries[1].value, 'localhost');
  assert.equal(entries[3].value, 'value');
  assert.equal(duplicates.length, 1);
  assert.equal(duplicates[0].key, 'PORT');
  assert.equal(duplicates[0].firstLine, 2);
  assert.equal(duplicates[0].line, 6);
});

test('checkEnvParity reports missing, empty, undocumented, and duplicate keys', () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(path.join(dir, '.env.example'), 'PORT=3000\nAPI_KEY=\nDB_URL=\n');
    fs.writeFileSync(path.join(dir, '.env'), 'PORT=8080\nAPI_KEY=\nEXTRA_FLAG=true\n');

    const res = checkEnvParity(dir);
    assert.equal(res.checked, true);
    const rules = res.issues.map((i) => i.rule).sort();
    assert.deepEqual(rules, ['env/empty-value', 'env/missing-key', 'env/undocumented-key']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scanContentForSecrets catches real patterns and ignores placeholders and inline ignores', () => {
  const fakeAws = 'AKIA' + '9X8Y7Z6W5V4U3T2S';
  const fakeHash = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';
  const sample = [
    `AWS_ACCESS_KEY_ID=${fakeAws}`,
    `API_HASH = "${fakeHash}"`,
    'API_KEY = "YOUR_API_KEY_PLACEHOLDER"',
    `API_HASH = "${fakeHash}" # envlint-ignore`,
  ].join('\n');

  const issues = scanContentForSecrets(sample, 'app.py');
  assert.equal(issues.length, 2);
  assert.equal(issues[0].rule, 'secret/aws-access-key');
  assert.equal(issues[1].rule, 'secret/generic-assignment');
  assert.ok(!issues[0].message.includes(fakeAws));
});

test('maskSecret masks sensitive strings safely', () => {
  assert.equal(maskSecret('short'), '****');
  assert.equal(maskSecret('abcdefghijklmno'), 'abcd...no');
});

test('CLI exits 0 on clean repo and 1 when secrets are found', () => {
  const dir = makeTempDir();
  const binPath = path.resolve('bin/envlint.js');
  try {
    fs.writeFileSync(path.join(dir, '.env.example'), 'PORT=3000\n');
    fs.writeFileSync(path.join(dir, '.env'), 'PORT=3000\n');
    fs.writeFileSync(path.join(dir, 'index.js'), 'console.log(process.env.PORT);\n');

    const out = execFileSync(process.execPath, [binPath, dir, '--json'], { encoding: 'utf8' });
    const parsed = JSON.parse(out);
    assert.equal(parsed.summary.errors, 0);

    const fakeAnthropic = 'sk-ant-' + 'api03-abcdefghijklmnopqrstuvwx';
    fs.writeFileSync(path.join(dir, 'leak.js'), `const k = "${fakeAnthropic}";\n`);

    assert.throws(
      () => execFileSync(process.execPath, [binPath, dir], { encoding: 'utf8' }),
      (err) => err.status === 1
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI quiet mode silences only clean scans', () => {
  const dir = makeTempDir();
  const run = (...args) => spawnSync(process.execPath, [path.resolve('bin/envlint.js'), dir, ...args], { encoding: 'utf8' });
  try {
    fs.writeFileSync(path.join(dir, '.env.example'), 'PORT=3000\n');
    fs.writeFileSync(path.join(dir, '.env'), 'PORT=3000\n');
    assert.match(run().stdout, /0 error\(s\), 0 warning\(s\)/);
    for (const args of [['-q'], ['--quiet', '--json'], ['--format', 'sarif', '--quiet']]) {
      const result = run(...args);
      assert.equal(result.status, 0);
      assert.equal(result.stdout, '');
      assert.equal(result.stderr, '');
    }

    fs.writeFileSync(path.join(dir, '.env'), 'PORT=3000\nEXTRA=1\n');
    const warning = run('--quiet');
    assert.equal(warning.status, 0);
    assert.match(warning.stdout, /env\/undocumented-key/);
    const strict = run('--quiet', '--strict');
    assert.equal(strict.status, 1);
    assert.equal(strict.stdout, warning.stdout);

    fs.writeFileSync(path.join(dir, '.env'), '');
    const error = run('-q', '--json');
    assert.equal(error.status, 1);
    assert.equal(JSON.parse(error.stdout).summary.errors, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runEnvlint supports --only-env and --only-secrets modes', () => {
  const dir = makeTempDir();
  try {
    fs.writeFileSync(path.join(dir, '.env.example'), 'A=1\n');
    const envOnly = runEnvlint(dir, { onlyEnv: true });
    assert.equal(envOnly.scannedFiles, 0);
    assert.equal(envOnly.envChecked, true);

    const secretsOnly = runEnvlint(dir, { onlySecrets: true });
    assert.equal(secretsOnly.envChecked, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scanDirectoryForSecrets respects .gitignore patterns and negations', () => {
  const dir = makeTempDir();
  try {
    const fakeAws = 'AKIA' + '9X8Y7Z6W5V4U3T2S';
    fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored-dir/\n*.secret.js\n!keep.secret.js\n');
    fs.mkdirSync(path.join(dir, 'ignored-dir'));
    fs.writeFileSync(path.join(dir, 'ignored-dir', 'leak.js'), `const a = "${fakeAws}";\n`);
    fs.writeFileSync(path.join(dir, 'skip.secret.js'), `const b = "${fakeAws}";\n`);
    fs.writeFileSync(path.join(dir, 'keep.secret.js'), `const c = "${fakeAws}";\n`);

    const res = scanDirectoryForSecrets(dir);
    assert.equal(res.issues.length, 1);
    assert.equal(res.issues[0].file, 'keep.secret.js');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI --format sarif produces valid SARIF 2.1.0 output', () => {
  const dir = makeTempDir();
  const binPath = path.resolve('bin/envlint.js');
  try {
    fs.writeFileSync(path.join(dir, '.env.example'), 'PORT=3000\n');
    fs.writeFileSync(path.join(dir, '.env'), 'PORT=3000\n');

    const out = execFileSync(process.execPath, [binPath, dir, '--format', 'sarif'], { encoding: 'utf8' });
    const sarif = JSON.parse(out);
    assert.equal(sarif.version, '2.1.0');
    assert.equal(sarif.runs[0].tool.driver.name, 'envlint');
    assert.deepEqual(sarif.runs[0].results, []);

    const sampleSarif = toSarif({
      issues: [{ severity: 'error', rule: 'env/missing-key', file: '.env', line: 2, message: 'Missing key' }],
    }, '0.2.0');
    assert.equal(sampleSarif.runs[0].results.length, 1);
    assert.equal(sampleSarif.runs[0].results[0].locations[0].physicalLocation.region.startLine, 2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('runEnvlint loads .envlintrc.json for ignorePaths, ignoreRules, and customRules', () => {
  const dir = makeTempDir();
  try {
    const customToken = 'int_tok_' + 'AbCdEfGhIjKlMnOpQrStUvWx';
    const fakeAws = 'AKIA' + '9X8Y7Z6W5V4U3T2S';
    fs.writeFileSync(
      path.join(dir, '.envlintrc.json'),
      JSON.stringify({
        ignorePaths: ['fixtures'],
        ignoreRules: ['env/undocumented-key'],
        customRules: [
          {
            id: 'secret/internal-token',
            label: 'Internal Token',
            pattern: '\\b(int_tok_[A-Za-z0-9]{20,})\\b',
          },
        ],
      })
    );
    fs.writeFileSync(path.join(dir, '.env.example'), 'PORT=3000\n');
    fs.writeFileSync(path.join(dir, '.env'), 'PORT=3000\nEXTRA=1\n');
    fs.mkdirSync(path.join(dir, 'fixtures'));
    fs.writeFileSync(path.join(dir, 'fixtures', 'ignored.js'), `const a = "${fakeAws}";\n`);
    fs.writeFileSync(path.join(dir, 'app.js'), `const t = "${customToken}";\n`);

    const res = runEnvlint(dir);
    assert.equal(res.summary.warnings, 0);
    assert.equal(res.summary.errors, 1);
    assert.equal(res.issues[0].rule, 'secret/internal-token');
    assert.equal(res.issues[0].file, 'app.js');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('generateEnvExample strips values while preserving comments and export prefix', () => {
  const src = '# App settings\nPORT=3000\nexport SECRET_KEY="super-secret"\n\nDEBUG=true\n';
  const expected = '# App settings\nPORT=\nexport SECRET_KEY=\n\nDEBUG=\n';
  assert.equal(generateEnvExample(src), expected);
});

test('CLI --init generates sanitized .env.example and respects --force', () => {
  const dir = makeTempDir();
  const binPath = path.resolve('bin/envlint.js');
  try {
    fs.writeFileSync(path.join(dir, '.env'), '# DB\nDB_PASS=mysecret99\nPORT=3000\n');
    const out = execFileSync(process.execPath, [binPath, dir, '--init'], { encoding: 'utf8' });
    assert.match(out, /Generated \.env\.example with 2 key\(s\)/);
    const created = fs.readFileSync(path.join(dir, '.env.example'), 'utf8');
    assert.equal(created, '# DB\nDB_PASS=\nPORT=\n');

    // Without --force it should refuse to overwrite
    assert.throws(
      () => execFileSync(process.execPath, [binPath, dir, '--init'], { encoding: 'utf8', stdio: 'pipe' }),
      (err) => err.status === 1
    );

    // With --force it overwrites cleanly
    execFileSync(process.execPath, [binPath, dir, '--init', '--force'], { encoding: 'utf8' });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scanContentForSecrets detects Google API keys, Discord webhooks, DB URLs, and GCP key IDs', () => {
  const fakeGoogle = 'AIza' + 'SyD9X8Y7Z6W5V4U3T2S1R0Q9P8O7N6M5L4K';
  const fakeDiscord = 'https://discord.com/api/webhooks/987654321098765432/' + 'AbCdEfGhIjKlMnOpQrStUvWxYz';
  const fakeDb = 'postgres://' + 'admin:S3cur3P@ss!@db.prod.internal:5432/app';
  const fakeGcp = '"private_key_id": "' + 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4' + '"';

  const content = [fakeGoogle, fakeDiscord, fakeDb, fakeGcp].join('\n');
  const issues = scanContentForSecrets(content, 'config.json');
  const rules = issues.map((i) => i.rule).sort();
  assert.deepEqual(rules, [
    'secret/database-url-password',
    'secret/discord-webhook',
    'secret/gcp-service-account',
    'secret/google-api-key',
  ]);
});

test('CLI --github-summary appends per-file counts without changing JSON or exit status', () => {
  const dir = makeTempDir();
  const summary = path.join(dir, 'summary.md');
  const run = (...args) => spawnSync(process.execPath, [path.resolve('bin/envlint.js'), dir, '--only-env', ...args], {
    encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summary },
  });
  try {
    fs.writeFileSync(summary, 'Existing step\n');
    fs.writeFileSync(path.join(dir, '.env.example'), 'MISSING=\nEMPTY=\nEMPTY=\n');
    fs.writeFileSync(path.join(dir, '.env'), 'EMPTY=\nEXTRA=1\n');
    const normal = run('--json');
    assert.equal(normal.status, 1);
    assert.equal(fs.readFileSync(summary, 'utf8'), 'Existing step\n');

    const reported = run('--github-summary', '--json');
    assert.equal(reported.status, normal.status);
    assert.deepEqual(JSON.parse(reported.stdout), JSON.parse(normal.stdout));
    const text = fs.readFileSync(summary, 'utf8');
    assert.ok(text.startsWith('Existing step\n'));
    assert.match(text, /\| <code>\.env<\/code> \| 1 \| 2 \|/);
    assert.match(text, /\| <code>\.env\.example<\/code> \| 1 \| 0 \|/);
    assert.match(text, /\| \*\*Total\*\* \| 2 \| 2 \|/);
    assert.doesNotMatch(text, /MISSING|EMPTY|EXTRA/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI --github-summary works with quiet clean scans and is a no-op without the file variable', () => {
  const dir = makeTempDir();
  const summary = path.join(dir, 'summary.md');
  const run = (value) => spawnSync(process.execPath, [
    path.resolve('bin/envlint.js'), dir, '--only-env', '--quiet', '--github-summary',
  ], { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: value } });
  try {
    fs.writeFileSync(path.join(dir, '.env.example'), 'PORT=3000\n');
    fs.writeFileSync(path.join(dir, '.env'), 'PORT=3000\n');
    const notInActions = run('');
    assert.equal(notInActions.status, 0);
    assert.equal(notInActions.stdout, '');
    assert.equal(fs.existsSync(summary), false);
    const clean = run(summary);
    assert.equal(clean.status, 0);
    assert.equal(clean.stdout, '');
    assert.match(fs.readFileSync(summary, 'utf8'), /\| \*\*Total\*\* \| 0 \| 0 \|/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('GitHub summary escapes filename markup and omits finding details', () => {
  const text = toGitHubSummary({
    issues: [
      { file: 'a|<b>\n[link].js', severity: 'error', message: 'sensitive finding detail' },
      { file: 'a|<b>\n[link].js', severity: 'warning', message: 'another detail' },
    ],
    summary: { errors: 1, warnings: 1 },
  });
  assert.match(text, /<code>a&#124;&#60;b&#62; &#91;link&#93;\.js<\/code> \| 1 \| 1/);
  assert.doesNotMatch(text, /<b>|sensitive finding detail|another detail/);
});

test('CLI --github-summary reports an unwritable summary path', () => {
  const dir = makeTempDir();
  try {
    const result = spawnSync(process.execPath, [path.resolve('bin/envlint.js'), dir, '--github-summary'], {
      encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: dir },
    });
    assert.equal(result.status, 2);
    assert.match(result.stderr, /Could not write GitHub Actions summary/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('scanContentForSecrets detects Twilio Account SID, Twilio API Key, and SendGrid API keys', () => {
  const fakeTwilioSid = 'AC' + 'a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4';
  const fakeTwilioKey = 'SK' + 'f4e3d2c1b0a9f8e7d6c5b4a3f2e1d0c9';
  const fakeSendGrid = 'SG.' + 'AbCdEfGhIjKlMnOpQrStUv' + '.' + 'WxYzAbCdEfGhIjKlMnOpQrStUvWxYz9876543210AbC';

  const content = [fakeTwilioSid, fakeTwilioKey, fakeSendGrid].join('\n');
  const issues = scanContentForSecrets(content, 'notify.js');
  const rules = issues.map((i) => i.rule).sort();
  assert.deepEqual(rules, [
    'secret/sendgrid-api-key',
    'secret/twilio-account-sid',
    'secret/twilio-api-key',
  ]);
});

test('CLI --staged scans only git staged files and ignores unstaged secrets', () => {
  const dir = makeTempDir();
  const binPath = path.resolve('bin/envlint.js');
  const fakeAws = 'AKIA' + 'IOSFODNN7EXAMPL9';
  try {
    execFileSync('git', ['init'], { cwd: dir, stdio: 'pipe' });
    fs.writeFileSync(path.join(dir, 'staged.js'), 'export const ok = true;\n');
    fs.writeFileSync(path.join(dir, 'unstaged.js'), `export const key = "${fakeAws}";\n`);
    execFileSync('git', ['add', 'staged.js'], { cwd: dir, stdio: 'pipe' });

    const cleanRun = spawnSync(process.execPath, [binPath, dir, '--only-secrets', '--staged', '--json'], {
      encoding: 'utf8',
    });
    assert.equal(cleanRun.status, 0);
    const cleanJson = JSON.parse(cleanRun.stdout);
    assert.equal(cleanJson.scannedFiles, 1);
    assert.equal(cleanJson.summary.errors, 0);

    // Now stage the file containing a secret and verify it is caught.
    execFileSync('git', ['add', 'unstaged.js'], { cwd: dir, stdio: 'pipe' });
    const failRun = spawnSync(process.execPath, [binPath, dir, '--only-secrets', '--staged', '--json'], {
      encoding: 'utf8',
    });
    assert.equal(failRun.status, 1);
    const failJson = JSON.parse(failRun.stdout);
    assert.equal(failJson.scannedFiles, 2);
    assert.equal(failJson.issues.some((i) => i.rule === 'secret/aws-access-key' && i.file === 'unstaged.js'), true);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
