import fs from 'node:fs';
import path from 'node:path';

/**
 * Parse a .env file into ordered key entries while tracking duplicate keys and line numbers.
 * @param {string} content
 * @returns {{ entries: Array<{ key: string, value: string, line: number }>, duplicates: Array<{ key: string, line: number, firstLine: number }> }}
 */
export function parseEnv(content) {
  const entries = [];
  const duplicates = [];
  const seen = new Map();
  const lines = content.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;

    const cleaned = raw.startsWith('export ') ? raw.slice(7).trim() : raw;
    const eqIndex = cleaned.indexOf('=');
    if (eqIndex <= 0) continue;

    const key = cleaned.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = cleaned.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    } else {
      const commentIdx = value.indexOf(' #');
      if (commentIdx !== -1) {
        value = value.slice(0, commentIdx).trim();
      }
    }

    const lineNumber = i + 1;
    if (seen.has(key)) {
      duplicates.push({ key, line: lineNumber, firstLine: seen.get(key) });
    } else {
      seen.set(key, lineNumber);
    }

    entries.push({ key, value, line: lineNumber });
  }

  return { entries, duplicates };
}

/**
 * Validate .env against .env.example in a directory.
 * @param {string} rootDir
 * @param {{ envFile?: string, exampleFile?: string }} [options]
 */
export function checkEnvParity(rootDir, options = {}) {
  const envName = options.envFile ?? '.env';
  const exampleName = options.exampleFile ?? '.env.example';
  const envPath = path.join(rootDir, envName);
  const examplePath = path.join(rootDir, exampleName);

  const issues = [];
  const hasEnv = fs.existsSync(envPath);
  const hasExample = fs.existsSync(examplePath);

  if (!hasEnv && !hasExample) {
    return { checked: false, issues };
  }

  let envParsed = { entries: [], duplicates: [] };
  let exampleParsed = { entries: [], duplicates: [] };

  if (hasExample) {
    exampleParsed = parseEnv(fs.readFileSync(examplePath, 'utf8'));
    for (const dup of exampleParsed.duplicates) {
      issues.push({
        severity: 'error',
        rule: 'env/duplicate-key',
        file: exampleName,
        line: dup.line,
        message: `Duplicate key "${dup.key}" (first defined on line ${dup.firstLine})`,
      });
    }
  }

  if (hasEnv) {
    envParsed = parseEnv(fs.readFileSync(envPath, 'utf8'));
    for (const dup of envParsed.duplicates) {
      issues.push({
        severity: 'error',
        rule: 'env/duplicate-key',
        file: envName,
        line: dup.line,
        message: `Duplicate key "${dup.key}" (first defined on line ${dup.firstLine})`,
      });
    }
  }

  if (hasEnv && hasExample) {
    const envMap = new Map(envParsed.entries.map((e) => [e.key, e]));
    const exampleMap = new Map(exampleParsed.entries.map((e) => [e.key, e]));

    for (const [key, entry] of exampleMap) {
      if (!envMap.has(key)) {
        issues.push({
          severity: 'error',
          rule: 'env/missing-key',
          file: envName,
          line: entry.line,
          message: `Missing key "${key}" defined in ${exampleName}:${entry.line}`,
        });
      } else if (envMap.get(key).value === '') {
        issues.push({
          severity: 'warning',
          rule: 'env/empty-value',
          file: envName,
          line: envMap.get(key).line,
          message: `Key "${key}" has an empty value`,
        });
      }
    }

    for (const [key, entry] of envMap) {
      if (!exampleMap.has(key)) {
        issues.push({
          severity: 'warning',
          rule: 'env/undocumented-key',
          file: envName,
          line: entry.line,
          message: `Key "${key}" is not documented in ${exampleName}`,
        });
      }
    }
  }

  return { checked: true, issues };
}

/**
 * Generate a sanitized .env.example template from .env content (strips values, preserves comments/layout).
 * @param {string} content
 */
export function generateEnvExample(content) {
  const lines = content.split(/\r?\n/);
  const out = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      out.push(line);
      continue;
    }

    const hasExport = trimmed.startsWith('export ');
    const cleaned = hasExport ? trimmed.slice(7).trim() : trimmed;
    const eqIndex = cleaned.indexOf('=');
    if (eqIndex <= 0) {
      out.push(line);
      continue;
    }

    const key = cleaned.slice(0, eqIndex).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      out.push(line);
      continue;
    }

    out.push(`${hasExport ? 'export ' : ''}${key}=`);
  }

  return out.join('\n').replace(/\n*$/, '\n');
}

/**
 * Create a sanitized .env.example from .env in rootDir.
 * @param {string} rootDir
 * @param {{ envFile?: string, exampleFile?: string, force?: boolean }} [options]
 */
export function initEnvExample(rootDir, options = {}) {
  const envName = options.envFile ?? '.env';
  const exampleName = options.exampleFile ?? '.env.example';
  const envPath = path.join(rootDir, envName);
  const examplePath = path.join(rootDir, exampleName);

  if (!fs.existsSync(envPath)) {
    throw new Error(`Source file not found: ${envPath}`);
  }
  if (fs.existsSync(examplePath) && !options.force) {
    throw new Error(`Target file already exists: ${examplePath} (pass --force to overwrite)`);
  }

  const raw = fs.readFileSync(envPath, 'utf8');
  const sanitized = generateEnvExample(raw);
  const { entries } = parseEnv(raw);
  fs.writeFileSync(examplePath, sanitized, 'utf8');

  return { written: true, targetPath: examplePath, keyCount: entries.length };
}
