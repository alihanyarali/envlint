import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_CONFIG = {
  envFile: '.env',
  exampleFile: '.env.example',
  ignorePaths: [],
  ignoreRules: [],
  customRules: [],
};

/**
 * Load optional .envlintrc.json from rootDir.
 * @param {string} rootDir
 */
export function loadConfig(rootDir) {
  const configPath = path.join(rootDir, '.envlintrc.json');
  if (!fs.existsSync(configPath)) {
    return { ...DEFAULT_CONFIG };
  }

  let raw;
  try {
    raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (err) {
    throw new Error(`Invalid .envlintrc.json: ${err.message}`);
  }

  const customRules = Array.isArray(raw.customRules)
    ? raw.customRules
        .filter((r) => r && typeof r.id === 'string' && typeof r.pattern === 'string')
        .map((r) => ({
          id: r.id,
          label: typeof r.label === 'string' ? r.label : r.id,
          regex: new RegExp(r.pattern, r.flags ?? 'g'),
          captureGroup: typeof r.captureGroup === 'number' ? r.captureGroup : 1,
        }))
    : [];

  return {
    envFile: typeof raw.envFile === 'string' ? raw.envFile : DEFAULT_CONFIG.envFile,
    exampleFile: typeof raw.exampleFile === 'string' ? raw.exampleFile : DEFAULT_CONFIG.exampleFile,
    ignorePaths: Array.isArray(raw.ignorePaths) ? raw.ignorePaths.map(String) : [],
    ignoreRules: Array.isArray(raw.ignoreRules) ? raw.ignoreRules.map(String) : [],
    customRules,
  };
}
