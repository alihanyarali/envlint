# envlint

Zero-dependency CLI & GitHub Action to validate `.env` parity against `.env.example` and catch hardcoded secrets before commit.

## Features

- **Zero runtime dependencies** — pure Node.js (`>= 18`), instant startup, easy to audit.
- **`.env` vs `.env.example` parity** — catches missing keys, duplicate keys, empty values, and undocumented variables.
- **Secret scanner** — detects AWS, GitHub, Anthropic, OpenAI, Stripe, Slack, Telegram tokens, PEM private keys, and high-risk hardcoded assignments.
- **Safe log output** — masks detected secrets (`abcd...xy`) so CI logs never expose leaked credentials.
- **Inline ignore** — add `envlint-ignore` on any line to suppress intentional test fixtures.
- **`.gitignore` aware** — automatically respects your repository's `.gitignore` rules (including globs and `!` negations).
- **CI, JSON & SARIF ready** — supports `--strict`, `--format json`, `--format sarif` (GitHub Code Scanning), `--only-env`, and `--only-secrets`.

## Quick Start

```bash
npx envlint-cli .
```

Or install globally:

```bash
npm install -g envlint-cli
envlint .
```

## CLI Options

```text
envlint [directory] [options]

Options:
  --only-env           Only validate .env against .env.example
  --only-secrets       Only scan source files for hardcoded secrets
  --strict             Exit with code 1 on warnings as well as errors
  --format <fmt>       Output format: text (default), json, sarif
  --json               Alias for --format json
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
      - uses: alihanyarali/envlint@v0.2.0
        with:
          directory: "."
          strict: "false"
```

## Programmatic API

```js
import { runEnvlint } from 'envlint-cli';

const result = runEnvlint('.', { onlySecrets: false });
console.log(result.summary);
```

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). New secret detectors, `.gitignore` support, SARIF output, and pre-commit integrations are welcome.

## License

[MIT](./LICENSE)
