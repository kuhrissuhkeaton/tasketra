# Contributing to Tasketra

Read the [project overview](README.md) and [architecture notes](docs/ARCHITECTURE.md). Confirm behavior against current source. Use a feature branch and synthetic examples. Keep secrets, account information and customer content out of code, fixtures, logs and issue reports.

## Verify a change

Use Node 24 and the committed lockfile. In a clean checkout, run these in order, stopping on the first failure.

```sh
npm ci
node node_modules/typescript/bin/tsc -b
npm test
npm run build
```

The [engineering workflow](.github/workflows/engineering.yml) runs the same checks. Use one Vitest invocation at a time. Record the final suite tally and commit. A targeted test helps diagnose problems but cannot establish a full pass. Reset the API GET cache between tests that use different answers for the same URL.

## Review a screen

Follow the route from src/next/NextApp.tsx to its page. Reuse the shared Shell, Logo and next.css tokens. Check keyboard operation, focus, text sizing, contrast, reduced motion and layout at desktop and phone widths. Include an empty, loading and error case. For Home, check that completed and undated tasks stay out of the agenda and that the seventh day is included.

## Pull request checklist

- Explain the user-visible outcome and how to reproduce it.
- Include test results, known gaps and relevant synthetic screenshots.
- Describe any schema, permission or integration changes and how to reverse the change safely.
- Update relevant documentation and add a release note for user-facing changes.
