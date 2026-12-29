# envlint

[![CI](https://github.com/alihanyarali/envlint/actions/workflows/ci.yml/badge.svg)](https://github.com/alihanyarali/envlint/actions/workflows/ci.yml)
[![npm version](https://img.shields.io/npm/v/%40alihanyarali%2Fenvlint.svg)](https://www.npmjs.com/package/@alihanyarali/envlint)
[![npm downloads](https://img.shields.io/npm/dm/%40alihanyarali%2Fenvlint.svg)](https://www.npmjs.com/package/@alihanyarali/envlint)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](./LICENSE)

Zero-dependency CLI & GitHub Action to validate `.env` parity against `.env.example` and catch hardcoded secrets before commit.

<p align="center">
  <img src="./docs/demo.svg" alt="envlint CLI output demo" width="820" />
</p>

## Why envlint?

Most teams end up chaining two separate tools to handle `.env` mistakes and leaked credentials. `envlint` solves both in one zero-dependency Node.js command:

| Feature | `envlint` | `gitleaks` | `dotenv-linter` |
| --- | :---: | :---: | :---: |
| `.env` vs `.env.example` parity | ✅ | ❌ | ✅ |
| Hardcoded secret scanning | ✅ | ✅ | ❌ |
| Zero runtime dependencies (`npx`) | ✅ | Binary (Go) | Binary (Rust) |
| Safe secret masking in CI logs | ✅ | Redact flag | N/A |
| GitHub Actions Job Summary (`--github-summary`) | ✅ | ❌ | ❌ |
| Fast pre-commit `--staged` scan | ✅ | ✅ | ❌ |
| SARIF 2.1.0 & JSON output | ✅ | ✅ | ❌ |
| Built-in `.env.example` generator (`--init`) | ✅ | ❌ | ❌ |

> **Need deep git-history forensics across millions of commits?** Pair with `gitleaks`.
> **Want instant `.env` parity + secret checks in Node.js CI and pre-commit hooks with zero setup?** Use `envlint`.

## Features

- **Zero runtime dependencies** — pure Node.js (`>= 18`), instant startup, easy to audit.
- **`.env` vs `.env.example` parity** — catches missing keys, duplicate keys, empty values, and undocumented variables.
- **Secret scanner** — detects AWS, GitHub, Anthropic, OpenAI, Google, Stripe, Slack, Telegram, Twilio, SendGrid, Discord webhooks, GCP/Firebase service accounts, database URLs with embedded credentials, PEM private keys, and high-risk hardcoded assignments.
- **Safe `.env.example` generator** — `envlint --init` strips all secret values while keeping keys and comments intact.
- **TypeScript ready** — ships built-in `.d.ts` type definitions and `.pre-commit-hooks.yaml`.
- **Safe log output** — masks detected secrets (`abcd...xy`) so CI logs never expose leaked credentials.
- **Inline ignore** — add `envlint-ignore` on any line to suppress intentional test fixtures.
- **`.gitignore` aware** — automatically respects your repository's `.gitignore` rules (including globs and `!` negations).
- **CI, JSON & SARIF ready** — supports `--strict`, `--quiet`, `--staged`, `--github-summary`, `--format json`, `--format sarif` (GitHub Code Scanning), `--only-env`, and `--only-secrets`.

## Quick Start

```bash
npx @alihanyarali/envlint .
```

Or install globally:

```bash
npm install -g @alihanyarali/envlint
envlint .
```

## CLI Options

```text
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
```

## GitHub Action Usage

Add `envlint` to `.github/workflows/envlint.yml`:

```yaml
name: envlint
on: [push, pull_request]

jobs:
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: alihanyarali/envlint@v0.5.0
        with:
          directory: "."
          strict: "false"
```

To append a Markdown table of error and warning counts per file to the GitHub Actions job summary, run:

```yaml
- run: npx @alihanyarali/envlint . --github-summary
```

The flag works with any output format, including quiet scans, and omits finding messages and secret values. Outside GitHub Actions (when `GITHUB_STEP_SUMMARY` is unset), the flag has no effect.

## GitLab CI

Add `envlint` to `.gitlab-ci.yml`:

```yaml
envlint:
  image: node:20
  script:
    - npx @alihanyarali/envlint .
```

## Bitbucket Pipelines

Add `envlint` to `bitbucket-pipelines.yml`:

```yaml
image: node:20

pipelines:
  default:
    - step:
        name: envlint
        script:
          - npx @alihanyarali/envlint .
```

## CircleCI

Example `.circleci/config.yml`:

```yaml
version: 2.1
jobs:
  envlint:
    docker:
      - image: cimg/node:lts
    steps:
      - checkout
      - run: npx @alihanyarali/envlint .

workflows:
  lint:
    jobs:
      - envlint
```

## Azure Pipelines

Example `azure-pipelines.yml` using the Node.js and npm preinstalled on the hosted Ubuntu image:

```yaml
trigger:
  - '*'

pool:
  vmImage: ubuntu-24.04

steps:
  - checkout: self
  - script: npx @alihanyarali/envlint .
    displayName: Run envlint
```

## pre-commit Hook

Add to `.pre-commit-config.yaml`:

```yaml
repos:
  - repo: https://github.com/alihanyarali/envlint
    rev: v0.4.0
    hooks:
      - id: envlint
```

## Configuration (`.envlintrc.json`)

Place an optional `.envlintrc.json` in your project root:

```json
{
  "envFile": ".env",
  "exampleFile": ".env.example",
  "ignorePaths": ["fixtures", "docs/samples"],
  "ignoreRules": ["env/undocumented-key"],
  "customRules": [
    {
      "id": "secret/internal-token",
      "label": "Internal Service Token",
      "pattern": "\\b(int_tok_[A-Za-z0-9]{20,})\\b"
    }
  ]
}
```

## Programmatic API

```js
import { runEnvlint } from '@alihanyarali/envlint';

const result = runEnvlint('.', { onlySecrets: false });
console.log(result.summary);
```

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). New secret detectors, `.gitignore` support, SARIF output, and pre-commit integrations are welcome.

## License

[MIT](./LICENSE)
