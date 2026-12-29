#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runEnvlint, toSarif, initEnvExample, loadConfig } from '../src/index.js';
import { toGitHubSummary } from '../src/github-summary.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

function printHelp() {
  console.log(`envlint v${pkg.version} — Validate .env parity & catch leaked secrets

Usage:
  envlint [directory] [options]

Options:
  --init               Generate a sanitized .env.example from .env
  --force              Overwrite existing .env.example when using --init
  --only-env           Only validate .env against .env.example
  --only-secrets       Only scan source files for hardcoded secrets
  --staged             Only scan files staged in git (fast pre-commit mode)
  --strict             Exit with code 1 on warnings as well as errors
  -q, --quiet          Print nothing when a scan has no errors or warnings (all formats)
  --format <fmt>       Output format: text (default), json, sarif
  --json               Alias for --format json
  --github-summary     Append per-file counts to the GitHub Actions job summary
  -v, --version        Show version
  -h, --help           Show this help message
`);
}

function parseArgs(argv) {
  const options = {
    dir: '.',
    init: false,
    force: false,
    onlyEnv: false,
    onlySecrets: false,
    staged: false,
    strict: false,
    quiet: false,
    githubSummary: false,
    format: 'text',
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') options.help = true;
    else if (arg === '-v' || arg === '--version') options.version = true;
    else if (arg === '--init') options.init = true;
    else if (arg === '--force') options.force = true;
    else if (arg === '--only-env') options.onlyEnv = true;
    else if (arg === '--only-secrets') options.onlySecrets = true;
    else if (arg === '--staged') options.staged = true;
    else if (arg === '--strict') options.strict = true;
    else if (arg === '-q' || arg === '--quiet') options.quiet = true;
    else if (arg === '--github-summary') options.githubSummary = true;
    else if (arg === '--json') options.format = 'json';
    else if (arg === '--format') {
      const next = argv[i + 1];
      if (!next || !['text', 'json', 'sarif'].includes(next)) {
        console.error(`Invalid --format value: ${next ?? '(missing)'}. Expected: text, json, sarif`);
        process.exit(2);
      }
      options.format = next;
      i += 1;
    } else if (arg.startsWith('--format=')) {
      const value = arg.slice('--format='.length);
      if (!['text', 'json', 'sarif'].includes(value)) {
        console.error(`Invalid --format value: ${value}. Expected: text, json, sarif`);
        process.exit(2);
      }
      options.format = value;
    } else if (!arg.startsWith('-')) options.dir = arg;
    else {
      console.error(`Unknown option: ${arg}`);
      process.exit(2);
    }
  }

  return options;
}

const opts = parseArgs(process.argv.slice(2));

if (opts.help) {
  printHelp();
  process.exit(0);
}

if (opts.version) {
  console.log(pkg.version);
  process.exit(0);
}

const targetDir = path.resolve(opts.dir);
if (!fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
  console.error(`Directory not found: ${targetDir}`);
  process.exit(2);
}

if (opts.init) {
  try {
    const cfg = loadConfig(targetDir);
    const res = initEnvExample(targetDir, {
      envFile: cfg.envFile,
      exampleFile: cfg.exampleFile,
      force: opts.force,
    });
    console.log(`Generated ${path.basename(res.targetPath)} with ${res.keyCount} key(s) (all values stripped).`);
    process.exit(0);
  } catch (err) {
    console.error(`envlint --init failed: ${err.message}`);
    process.exit(1);
  }
}

let result;
try {
  result = runEnvlint(targetDir, {
    onlyEnv: opts.onlyEnv,
    onlySecrets: opts.onlySecrets,
    staged: opts.staged,
  });
} catch (err) {
  console.error(`envlint failed: ${err.message}`);
  process.exit(2);
}

if (opts.githubSummary && process.env.GITHUB_STEP_SUMMARY) {
  try {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, toGitHubSummary(result), 'utf8');
  } catch (err) {
    console.error(`Could not write GitHub Actions summary: ${err.message}`);
    process.exit(2);
  }
}

if (opts.quiet && result.summary.errors === 0 && result.summary.warnings === 0) process.exit(0);

if (opts.format === 'json') {
  console.log(JSON.stringify(result, null, 2));
} else if (opts.format === 'sarif') {
  console.log(JSON.stringify(toSarif(result, pkg.version), null, 2));
} else {
  for (const issue of result.issues) {
    const tag = issue.severity === 'error' ? 'ERROR' : 'WARN ';
    console.log(`[${tag}] ${issue.file}:${issue.line} (${issue.rule}) ${issue.message}`);
  }
  console.log(
    `\nenvlint: ${result.summary.errors} error(s), ${result.summary.warnings} warning(s) across ${result.scannedFiles} scanned file(s).`
  );
}

const failed = result.summary.errors > 0 || (opts.strict && result.summary.warnings > 0);
process.exit(failed ? 1 : 0);
