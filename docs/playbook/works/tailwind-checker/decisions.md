# Decisions: tailwind-checker

| ID | Date | Decision | Who decided | Their words |
|----|------|----------|-------------|-------------|
| tailwind-checker-1 | 2026-12-21 | Of what the review of the owner's project wikis found, the static checker comes first: Tailwind classes it does not read, and the false positives on the parts of a Card and on local icon components. How mocks are made comes in a later work. | Owner | chose "Checker primero (Recomendado)" over mocks first and everything in one work |
| tailwind-checker-2 | 2026-12-21 | Replaces playstyle-22 in part: a static finding blocks the end of the turn only when the change added it, compared with the copy of the file kept before the edit. Findings that were already there are counted in the message and do not block. This holds for every static rule, not only for Tailwind; `audit` still shows them all. | Owner | chose "Solo errores nuevos (Recomendado)" over blocking on the whole file as today and Tailwind findings only warning |
| tailwind-checker-3 | 2026-12-21 | A colour class of Tailwind's own palette (`bg-green-500`, `text-zinc-400`) breaks `floor/token-color`, except a colour the project defines in its theme. | Owner | chose "Sí, salvo los propios (Recomendado)" over only in projects with colour tokens and only hand-written values |
| tailwind-checker-4 | 2026-12-21 | The spec of tailwind-checker is accepted, with its four units built one after the other: 1, 2, 3a, 3b. | Owner | "Acepto (Recomendado)" |
