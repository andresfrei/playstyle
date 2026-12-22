---
paths:
  - "plugins/playstyle/scripts/render-artboards.js"
  - "plugins/playstyle/mock/render*.js"
  - "tests/fixtures/mock/**"
  - "tests/mock/**"
---

# The render of artboards

- The fixture runtime is never stricter than the real one, or a test passes on a failure the real one never reports: check a new failure rule on a real canvas too (mocks, learned 2026-12-22).
