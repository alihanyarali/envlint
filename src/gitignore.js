import fs from 'node:fs';
import path from 'node:path';

function globToRegex(pattern) {
  let regexStr = '';
  let i = 0;
  while (i < pattern.length) {
    const ch = pattern[i];
    if (ch === '*') {
      if (pattern[i + 1] === '*') {
        if (pattern[i + 2] === '/') {
          regexStr += '(?:.*/)?';
          i += 3;
          continue;
        }
        regexStr += '.*';
        i += 2;
        continue;
      }
      regexStr += '[^/]*';
      i += 1;
    } else if (ch === '?') {
      regexStr += '[^/]';
      i += 1;
    } else if ('\\^$.|+()[]{}'.includes(ch)) {
      regexStr += `\\${ch}`;
      i += 1;
    } else {
      regexStr += ch;
      i += 1;
    }
  }
  return regexStr;
}

/**
 * Parse .gitignore lines into an ordered matcher list.
 * @param {string} content
 */
export function parseGitignore(content) {
  const rules = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    let negated = false;
    let pattern = trimmed;
    if (pattern.startsWith('!')) {
      negated = true;
      pattern = pattern.slice(1);
    }

    const dirOnly = pattern.endsWith('/');
    if (dirOnly) pattern = pattern.slice(0, -1);

    const anchored = pattern.startsWith('/');
    if (anchored) pattern = pattern.slice(1);
    if (!pattern) continue;

    const hasSlash = pattern.includes('/');
    const body = globToRegex(pattern);

    const regex = anchored || hasSlash
      ? new RegExp(`^${body}(?:/.*)?$`)
      : new RegExp(`(?:^|/)${body}(?:/.*)?$`);

    rules.push({ negated, dirOnly, regex });
  }
  return rules;
}

/**
 * Load .gitignore from rootDir if present and return a predicate `(relPath, isDir) => boolean`.
 * @param {string} rootDir
 */
export function createGitignoreMatcher(rootDir) {
  const gitignorePath = path.join(rootDir, '.gitignore');
  if (!fs.existsSync(gitignorePath)) {
    return () => false;
  }

  const rules = parseGitignore(fs.readFileSync(gitignorePath, 'utf8'));
  return (relPath, isDir = false) => {
    const normalized = relPath.replaceAll('\\', '/').replace(/^\.\//, '');
    let ignored = false;
    for (const rule of rules) {
      if (rule.dirOnly && !isDir && !normalized.includes('/')) continue;
      if (rule.regex.test(normalized)) {
        ignored = !rule.negated;
      }
    }
    return ignored;
  };
}
