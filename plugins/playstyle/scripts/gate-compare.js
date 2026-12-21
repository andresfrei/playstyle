// Which findings of a changed file the change added (tailwind-checker-2), used by gate-stop.js.
// Two findings are the same when rule and message are the same, whatever their line.

const same = (f) => `${f.rule}\u0000${f.message}`;

function group(findings) {
  const groups = new Map();
  for (const f of findings) groups.set(same(f), [...(groups.get(same(f)) ?? []), f]);
  return groups;
}

// `now` and `before`: the findings of one file as it is and as it was; `before` is null when there
// is nothing to compare with (all are new). Returns { added, older }, both from `now`. When there are
// more of a finding now than before, the extras are new. Which of the equal ones was added cannot be
// known: the last ones are taken, and their message says where all of them are.
export function splitNew(now, before) {
  const then = group(before ?? []);
  const added = new Map(); // finding -> the finding to report
  for (const [key, findings] of group(now)) {
    const were = Math.min(findings.length, then.get(key)?.length ?? 0);
    const note = were === 0
      ? ''
      : ` (the same finding is on lines ${findings.map((f) => f.line).join(', ')}; ${were} ${were === 1 ? 'was' : 'were'} there before)`;
    for (const f of findings.slice(were)) added.set(f, note === '' ? f : { ...f, message: `${f.message}${note}` });
  }
  return { added: now.filter((f) => added.has(f)).map((f) => added.get(f)), older: now.filter((f) => !added.has(f)) };
}
