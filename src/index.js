import { checkEnvParity, parseEnv } from './env-parser.js';
import { scanDirectoryForSecrets, scanContentForSecrets, maskSecret, SECRET_RULES } from './secret-scanner.js';
import { parseGitignore, createGitignoreMatcher } from './gitignore.js';
import { toSarif } from './sarif.js';

export {
  checkEnvParity,
  parseEnv,
  scanDirectoryForSecrets,
  scanContentForSecrets,
  maskSecret,
  SECRET_RULES,
  parseGitignore,
  createGitignoreMatcher,
  toSarif,
};

/**
 * Run envlint checks on a target directory.
 * @param {string} rootDir
 * @param {{ onlyEnv?: boolean, onlySecrets?: boolean, envFile?: string, exampleFile?: string }} [options]
 */
export function runEnvlint(rootDir, options = {}) {
  const issues = [];
  let scannedFiles = 0;
  let envChecked = false;

  if (!options.onlySecrets) {
    const envResult = checkEnvParity(rootDir, options);
    envChecked = envResult.checked;
    issues.push(...envResult.issues);
  }

  if (!options.onlyEnv) {
    const secretResult = scanDirectoryForSecrets(rootDir);
    scannedFiles = secretResult.scannedFiles;
    issues.push(...secretResult.issues);
  }

  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');

  return {
    rootDir,
    envChecked,
    scannedFiles,
    issues,
    summary: {
      errors: errors.length,
      warnings: warnings.length,
      total: issues.length,
    },
  };
}
