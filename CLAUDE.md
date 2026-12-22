# Playstyle

- Do not ask before pushing a unit's branch, opening its pull request, or merging it into `main` once `npm test` passes: do it and report the link (owner, 2026-12-08: "hazlo tu y recuerdalo para este repo").

- Checks: `npm test` (node:test, every rule a script checks with a passing and a failing fixture) (audit-2026-12-08-1, audit-2026-12-22-4). When only the "120 links" test of `tests/rendered/cli.test.js` fails, rerun it alone before reading it as a regression: it depends on the machine's load (tailwind-checker, learned 2026-12-21).

- A new check of design rules stops the work, and only on what the change adds; what was already there is reported, grouped, and changed only when the owner asks (tailwind-checker-2, mocks-12).
