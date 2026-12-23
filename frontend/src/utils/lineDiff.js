const MAX_CELLS = 4_000_000;

/** Line-by-line diff. Returns [{ type: 'same' | 'add' | 'del', text, oldNo, newNo }] */
export function diffLines(before = '', after = '') {
  const split = (text) => (text === '' ? [] : text.replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n'));
  const a = split(before);
  const b = split(after);

  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }

  const rows = [];
  const same = (i, j) => rows.push({ type: 'same', text: a[i], oldNo: i + 1, newNo: j + 1 });
  const del = (i) => rows.push({ type: 'del', text: a[i], oldNo: i + 1 });
  const add = (j) => rows.push({ type: 'add', text: b[j], newNo: j + 1 });

  for (let i = 0; i < start; i++) same(i, i);

  const n = endA - start;
  const m = endB - start;
  if (n * m > MAX_CELLS) {
    for (let i = start; i < endA; i++) del(i);
    for (let j = start; j < endB; j++) add(j);
  } else {
    const width = m + 1;
    const lcs = new Uint32Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * width + j] =
          a[start + i] === b[start + j] ? lcs[(i + 1) * width + j + 1] + 1 : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && a[start + i] === b[start + j]) same(start + i++, start + j++);
      else if (i < n && (j === m || lcs[(i + 1) * width + j] >= lcs[i * width + j + 1])) del(start + i++);
      else add(start + j++);
    }
  }

  for (let k = 0; k < a.length - endA; k++) same(endA + k, endB + k);
  return rows;
}

/** Folds long unchanged runs into { type: 'gap', count }, keeping `context` lines around each change. */
export function foldDiff(rows, context = 3) {
  const keep = new Uint8Array(rows.length);
  rows.forEach((row, i) => {
    if (row.type === 'same') return;
    for (let k = Math.max(0, i - context); k <= Math.min(rows.length - 1, i + context); k++) keep[k] = 1;
  });
  const out = [];
  let hidden = 0;
  rows.forEach((row, i) => {
    if (keep[i]) {
      if (hidden) out.push({ type: 'gap', count: hidden });
      hidden = 0;
      out.push(row);
    } else hidden++;
  });
  if (hidden) out.push({ type: 'gap', count: hidden });
  return out;
}
