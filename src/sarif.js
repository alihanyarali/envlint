import { SECRET_RULES } from './secret-scanner.js';

const ENV_RULES = [
  { id: 'env/missing-key', label: 'Missing key defined in .env.example' },
  { id: 'env/duplicate-key', label: 'Duplicate key in .env file' },
  { id: 'env/empty-value', label: 'Empty value in .env file' },
  { id: 'env/undocumented-key', label: 'Key in .env not documented in .env.example' },
];

/**
 * Convert an envlint run result into SARIF 2.1.0 format for GitHub Code Scanning.
 * @param {ReturnType<import('./index.js').runEnvlint>} result
 * @param {string} version
 */
export function toSarif(result, version = '0.2.0') {
  const allRules = [...ENV_RULES, ...SECRET_RULES].map((r) => ({
    id: r.id,
    shortDescription: { text: r.label },
  }));

  return {
    $schema: 'https://json.schemastore.org/sarif-2.1.0.json',
    version: '2.1.0',
    runs: [
      {
        tool: {
          driver: {
            name: 'envlint',
            version,
            informationUri: 'https://github.com/alihanyarali/envlint',
            rules: allRules,
          },
        },
        results: result.issues.map((issue) => ({
          ruleId: issue.rule,
          level: issue.severity === 'error' ? 'error' : 'warning',
          message: { text: issue.message },
          locations: [
            {
              physicalLocation: {
                artifactLocation: { uri: issue.file },
                region: { startLine: issue.line },
              },
            },
          ],
        })),
      },
    ],
  };
}
