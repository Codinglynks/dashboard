function removeOnce(text: string, open: string, close: string): string {
  let result = '';
  let position = 0;
  for (;;) {
    const start = text.indexOf(open, position);
    const end = start === -1 ? -1 : text.indexOf(close, start + open.length);
    if (end === -1) return result + text.slice(position);
    result += text.slice(position, start);
    position = end + close.length;
  }
}

/**
 * Retire tout ce qui se trouve entre `open` et `close`, délimiteurs compris, même ce que les premiers retraits font
 * apparaître. Sans expression régulière : elle serait lente sur une longue suite de `<`.
 */
export function removeBetween(text: string, open: string, close: string): string {
  let result = text;
  let previous: string;
  do {
    previous = result;
    result = removeOnce(result, open, close);
  } while (result !== previous);
  return result;
}
