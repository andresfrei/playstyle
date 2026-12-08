# Decisions: audit-2026-12-08

| ID | Date | Decision | Who decided | Their words |
|----|------|----------|-------------|-------------|
| audit-2026-12-08-1 | 2026-12-08 | A change is checked with `npm test` (node:test, every rule with a passing and a failing fixture), written as the `Checks` line of the project's `CLAUDE.md`. Finding: no wiki page nor `CLAUDE.md` said how a change is checked; `npm test` was only in `README.md:32`. | Owner | chose "Sí, `npm test` (Recomendado)" over leaving it Open |
| audit-2026-12-08-2 | 2026-12-08 | Playstyle's `audit` keeps its name, and its description is narrowed to a design audit of an app's screens, naming playbook's `audit` as the one for the wiki, setup and tools. Finding: `plugins/playstyle/skills/audit/SKILL.md:3` triggered "whenever the user asks for an audit… even if they do not say "audit"", as `playbook:audit` does. | Owner | chose "Acotar el disparador (Recomendado)" over renaming it `design-audit` and leaving it |
| audit-2026-12-08-3 | 2026-12-08 | Playstyle is licensed under MIT, as playbook is: a `LICENSE` file at the root and in the plugin folder, and `"license": "MIT"` in `plugin.json` and both `package.json`. | Owner | chose "MIT (Recomendado)" over Apache-2.0 and leaving it Open |
