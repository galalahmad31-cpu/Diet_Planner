# Automated test coverage

The repository uses Node's built-in test runner; no second test framework or duplicate runner is introduced.

- `npm run test:unit`: release/runtime configuration, lockfile consistency, and pinned browser SDK checks.
- `npm run test:integration`: serverless API method and malformed-ID guards, with no production database writes.
- `npm run test:e2e`: read-only HTTP smoke tests against a deployed HTTPS URL. Set `E2E_BASE_URL` or provide it through the manual GitHub Actions workflow input.

The current E2E suite intentionally does not create users, modify patient records, save diet plans, publish plans, or change subscriptions. Those scenarios require a separate non-production Supabase project with dedicated professional/patient fixtures and explicit test data cleanup. Never point write-enabled workflow tests at production.
