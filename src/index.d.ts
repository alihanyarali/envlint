export interface EnvEntry {
  key: string;
  value: string;
  line: number;
}

export interface EnvDuplicate {
  key: string;
  line: number;
  firstLine: number;
}

export interface EnvLintIssue {
  severity: 'error' | 'warning';
  rule: string;
  file: string;
  line: number;
  message: string;
}

export interface EnvLintResult {
  rootDir: string;
  envChecked: boolean;
  scannedFiles: number;
  issues: EnvLintIssue[];
  summary: {
    errors: number;
    warnings: number;
    total: number;
  };
}

export interface EnvLintOptions {
  onlyEnv?: boolean;
  onlySecrets?: boolean;
  staged?: boolean;
  envFile?: string;
  exampleFile?: string;
}

export interface SecretRule {
  id: string;
  label: string;
  regex: RegExp;
  captureGroup?: number;
}

export interface EnvLintConfig {
  envFile: string;
  exampleFile: string;
  ignorePaths: string[];
  ignoreRules: string[];
  customRules: SecretRule[];
}

export const SECRET_RULES: SecretRule[];
export const DEFAULT_CONFIG: EnvLintConfig;

export function parseEnv(content: string): { entries: EnvEntry[]; duplicates: EnvDuplicate[] };
export function checkEnvParity(
  rootDir: string,
  options?: { envFile?: string; exampleFile?: string }
): { checked: boolean; issues: EnvLintIssue[] };
export function generateEnvExample(content: string): string;
export function initEnvExample(
  rootDir: string,
  options?: { envFile?: string; exampleFile?: string; force?: boolean }
): { written: boolean; targetPath: string; keyCount: number };
export function scanContentForSecrets(
  content: string,
  relativeFile: string,
  options?: { rules?: SecretRule[]; ignoreRules?: Set<string> }
): EnvLintIssue[];
export function scanDirectoryForSecrets(
  rootDir: string,
  options?: {
    useGitignore?: boolean;
    ignorePaths?: string[];
    ignoreRules?: string[];
    customRules?: SecretRule[];
    staged?: boolean;
  }
): { scannedFiles: number; issues: EnvLintIssue[] };
export function maskSecret(value: string): string;
export function parseGitignore(content: string): Array<{ negated: boolean; dirOnly: boolean; regex: RegExp }>;
export function createGitignoreMatcher(rootDir: string): (relPath: string, isDir?: boolean) => boolean;
export function loadConfig(rootDir: string): EnvLintConfig;
export function toSarif(result: EnvLintResult, version?: string): Record<string, unknown>;
export function toGitHubSummary(result: EnvLintResult): string;
export function runEnvlint(rootDir: string, options?: EnvLintOptions): EnvLintResult;
