import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createGitignoreMatcher } from './gitignore.js';

const DEFAULT_IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.venv',
  'venv',
  '__pycache__',
  'coverage',
  '.cache',
]);

const DEFAULT_IGNORED_FILES = new Set([
  'package-lock.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lockb',
]);

const TEXT_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.mts', '.cts', '.jsx', '.tsx',
  '.py', '.rb', '.go', '.rs', '.java', '.kt', '.php', '.cs',
  '.sh', '.bash', '.zsh', '.ps1', '.bat', '.cmd',
  '.json', '.yaml', '.yml', '.toml', '.ini', '.cfg', '.conf',
  '.env', '.txt', '.md', '.xml', '.properties', '.tf', '.tfvars',
]);

const PLACEHOLDER_RE = /(your[_-]?|example|sample|dummy|test[_-]?key|placeholder|changeme|replace[_-]?me|xxx+|000000|123456|<[^>]+>|\$\{[^}]+\})/i;

export const SECRET_RULES = [
  {
    id: 'secret/aws-access-key',
    label: 'AWS Access Key ID',
    regex: /\b(AKIA[0-9A-Z]{16})\b/g,
  },
  {
    id: 'secret/github-pat',
    label: 'GitHub Personal Access Token',
    regex: /\b(ghp_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{82})\b/g,
  },
  {
    id: 'secret/anthropic-api-key',
    label: 'Anthropic API Key',
    regex: /\b(sk-ant-[A-Za-z0-9_-]{20,})\b/g,
  },
  {
    id: 'secret/openai-api-key',
    label: 'OpenAI API Key',
    regex: /\b(sk-(?:proj-)?[A-Za-z0-9_-]{20,})\b/g,
  },
  {
    id: 'secret/stripe-live-key',
    label: 'Stripe Live Secret Key',
    regex: /\b(sk_live_[0-9a-zA-Z]{24,})\b/g,
  },
  {
    id: 'secret/slack-token',
    label: 'Slack Token',
    regex: /\b(xox[baprs]-[0-9A-Za-z-]{10,})\b/g,
  },
  {
    id: 'secret/telegram-bot-token',
    label: 'Telegram Bot Token',
    regex: /\b(\d{8,10}:[A-Za-z0-9_-]{35})\b/g,
  },
  {
    id: 'secret/google-api-key',
    label: 'Google API Key',
    regex: /\b(AIza[0-9A-Za-z_-]{35})\b/g,
  },
  {
    id: 'secret/discord-webhook',
    label: 'Discord Webhook URL',
    regex: /(https:\/\/discord(?:app)?\.com\/api\/webhooks\/\d+\/[A-Za-z0-9_-]{20,})/g,
  },
  {
    id: 'secret/database-url-password',
    label: 'Database URL with Embedded Credentials',
    regex: /\b((?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s/"']+:[^@\s"']{6,}@[^\s"']+)/gi,
  },
  {
    id: 'secret/gcp-service-account',
    label: 'GCP / Firebase Service Account Key ID',
    regex: /"private_key_id"\s*:\s*"([0-9a-f]{40})"/gi,
    captureGroup: 1,
  },
  {
    id: 'secret/twilio-account-sid',
    label: 'Twilio Account SID',
    regex: /\b(AC[0-9a-f]{32})\b/gi,
  },
  {
    id: 'secret/twilio-api-key',
    label: 'Twilio API Key SID',
    regex: /\b(SK[0-9a-f]{32})\b/gi,
  },
  {
    id: 'secret/sendgrid-api-key',
    label: 'SendGrid API Key',
    regex: /\b(SG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43})\b/g,
  },
  {
    id: 'secret/private-key',
    label: 'Private Key Block',
    regex: /(-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----)/g,
  },
  {
    id: 'secret/generic-assignment',
    label: 'Hardcoded Secret Assignment',
    regex: /\b(?:API_HASH|API_SECRET|API_KEY|ACCESS_TOKEN|SECRET_KEY|PRIVATE_KEY|AUTH_TOKEN|CLIENT_SECRET)\s*[:=]\s*["']([^"'\s]{16,})["']/gi,
    captureGroup: 1,
  },
];

export function maskSecret(value) {
  if (!value || value.length <= 8) return '****';
  return `${value.slice(0, 4)}...${value.slice(-2)}`;
}

function isTextCandidate(filePath) {
  const base = path.basename(filePath);
  if (DEFAULT_IGNORED_FILES.has(base)) return false;
  if (base === '.env' || base.startsWith('.env.')) return base !== '.env.example';
  const ext = path.extname(base).toLowerCase();
  return TEXT_EXTENSIONS.has(ext);
}

function walkFiles(dir, rootDir, isIgnored, collected = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return collected;
  }

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(rootDir, fullPath).replaceAll('\\', '/');

    if (entry.isDirectory()) {
      if (DEFAULT_IGNORED_DIRS.has(entry.name)) continue;
      if (isIgnored(relPath, true)) continue;
      walkFiles(fullPath, rootDir, isIgnored, collected);
    } else if (entry.isFile()) {
      if (isIgnored(relPath, false)) continue;
      if (isTextCandidate(fullPath)) {
        collected.push(fullPath);
      }
    }
  }
  return collected;
}

/**
 * Scan a text string for leaked secrets.
 * @param {string} content
 * @param {string} relativeFile
 * @param {{ rules?: typeof SECRET_RULES, ignoreRules?: Set<string> }} [options]
 */
export function scanContentForSecrets(content, relativeFile, options = {}) {
  const issues = [];
  const lines = content.split(/\r?\n/);
  const rules = options.rules ?? SECRET_RULES;
  const ignoreRules = options.ignoreRules ?? new Set();

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.includes('envlint-ignore')) continue;

    for (const rule of rules) {
      if (ignoreRules.has(rule.id)) continue;
      rule.regex.lastIndex = 0;
      let match;
      while ((match = rule.regex.exec(line)) !== null) {
        const secretValue = match[rule.captureGroup ?? 1] ?? match[0];
        if (PLACEHOLDER_RE.test(secretValue)) continue;

        issues.push({
          severity: 'error',
          rule: rule.id,
          file: relativeFile,
          line: i + 1,
          message: `Potential ${rule.label} detected (${maskSecret(secretValue)})`,
        });
      }
    }
  }

  return issues;
}

function getStagedFiles(rootDir, isIgnored) {
  const output = execFileSync(
    'git',
    ['diff', '--cached', '--name-only', '--diff-filter=ACMR'],
    { cwd: rootDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }
  );
  const collected = [];
  for (const line of output.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const relPath = trimmed.replaceAll('\\', '/');
    if (isIgnored(relPath, false)) continue;
    const fullPath = path.resolve(rootDir, trimmed);
    if (!fs.existsSync(fullPath) || !fs.statSync(fullPath).isFile()) continue;
    if (isTextCandidate(fullPath)) collected.push(fullPath);
  }
  return collected;
}

/**
 * Recursively scan a directory (or only git staged files) for hardcoded secrets.
 * @param {string} rootDir
 * @param {{ useGitignore?: boolean, ignorePaths?: string[], ignoreRules?: string[], customRules?: typeof SECRET_RULES, staged?: boolean }} [options]
 */
export function scanDirectoryForSecrets(rootDir, options = {}) {
  const gitignoreMatch = options.useGitignore === false ? () => false : createGitignoreMatcher(rootDir);
  const extraIgnores = options.ignorePaths ?? [];
  const isIgnored = (relPath, isDir) => {
    if (gitignoreMatch(relPath, isDir)) return true;
    return extraIgnores.some((p) => {
      const norm = p.replaceAll('\\', '/').replace(/\/$/, '');
      return relPath === norm || relPath.startsWith(`${norm}/`);
    });
  };

  const files = options.staged
    ? getStagedFiles(rootDir, isIgnored)
    : walkFiles(rootDir, rootDir, isIgnored);
  const rules = [...SECRET_RULES, ...(options.customRules ?? [])];
  const ignoreRules = new Set(options.ignoreRules ?? []);
  const issues = [];

  for (const filePath of files) {
    const stat = fs.statSync(filePath);
    if (stat.size > 1024 * 1024) continue; // skip files > 1 MB

    const content = fs.readFileSync(filePath, 'utf8');
    if (content.includes('\0')) continue; // skip binary files

    const rel = path.relative(rootDir, filePath).replaceAll('\\', '/');
    issues.push(...scanContentForSecrets(content, rel, { rules, ignoreRules }));
  }

  return { scannedFiles: files.length, issues };
}
