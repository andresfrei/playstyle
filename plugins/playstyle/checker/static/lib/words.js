// Splits a name into lower-case words: "priceTotal", "price-total", "price_total", "a.b" -> [price, total].
export function words(name) {
  const out = [];
  let word = '';
  const flush = () => {
    if (word !== '') out.push(word.toLowerCase());
    word = '';
  };
  for (const ch of String(name)) {
    if (ch === '-' || ch === '_' || ch === '.' || ch === ' ') flush();
    else if (ch >= 'A' && ch <= 'Z') {
      flush();
      word = ch;
    } else word += ch;
  }
  flush();
  return out;
}

export const hasWord = (name, ...list) => words(name).some((w) => list.includes(w));
