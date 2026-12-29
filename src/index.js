import { checkEnvParity, parseEnv, generateEnvExample, initEnvExample } from './env-parser.js';
import { scanDirectoryForSecrets, scanContentForSecrets, maskSecret, SECRET_RULES } from './secret-scanner.js';
import { parseGitignore, createGitignoreMatcher } from './gitignore.js';
import { toSarif } from './sarif.js';
import { toGitHubSummary } from './github-summary.js';
import { loadConfig, DEFAULT_CONFIG } from './config.js';

export {
  checkEnvParity,
  parseEnv,
  generateEnvExample,
  initEnvExample,
  scanDirectoryForSecrets,
  scanContentForSecrets,
  maskSecret,
  SECRET_RULES,
  parseGitignore,
  createGitignoreMatcher,
  toSarif,
  toGitHubSummary,
  loadConfig,
  DEFAULT_CONFIG,
};

/**
 * Run envlint checks on a target directory.
 * @param {string} rootDir
 * @param {{ onlyEnv?: boolean, onlySecrets?: boolean, staged?: boolean, envFile?: string, exampleFile?: string }} [options]
 */
export function runEnvlint(rootDir, options = {}) {
  const config = loadConfig(rootDir);
  const ignoreRulesSet = new Set(config.ignoreRules);
  const issues = [];
  let scannedFiles = 0;
  let envChecked = false;

  if (!options.onlySecrets) {
    const envResult = checkEnvParity(rootDir, {
      envFile: options.envFile ?? config.envFile,
      exampleFile: options.exampleFile ?? config.exampleFile,
    });
    envChecked = envResult.checked;
    issues.push(...envResult.issues.filter((i) => !ignoreRulesSet.has(i.rule)));
  }

  if (!options.onlyEnv) {
    const secretResult = scanDirectoryForSecrets(rootDir, {
      ignorePaths: config.ignorePaths,
      ignoreRules: config.ignoreRules,
      customRules: config.customRules,
      staged: options.staged,
    });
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
