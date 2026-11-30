// @ts-check
// Asterisms: the faint lines of a constellation. Each directory joins its brightest alive stars (by cumulative churn)
// with a minimum spanning tree, like the bright stars that make up a figure on a real chart.

/** At most this many stars of one directory join its asterism. */
export const MAX_ASTERISM = 14;
export const MAX_EDGES = MAX_ASTERISM - 1;

/**
 * How many of a directory's `alive` stars join its figure.
 * @param {number} alive
 */
export function asterismSize(alive) {
  return Math.min(alive, MAX_ASTERISM, 3 + Math.floor(Math.sqrt(alive)));
}

const picked = new Int32Array(MAX_ASTERISM);
const pickedWeight = new Float64Array(MAX_ASTERISM);
const best = new Float64Array(MAX_ASTERISM);
const parent = new Int32Array(MAX_ASTERISM);
const joined = new Uint8Array(MAX_ASTERISM);

/**
 * Writes the figure of one directory into `out` as pairs of FileNode ids (lower id first), and returns the edge count.
 * Ties in brightness go to the lower id, so the figure depends only on which stars are shown and their churn.
 * @param {ArrayLike<number>} files  the directory's FileNode ids are files[start .. end)
 * @param {number} start
 * @param {number} end
 * @param {ArrayLike<number>} shown   nonzero for stars that are on the sky
 * @param {ArrayLike<number>} weight  brightness, e.g. cumulative churn
 * @param {ArrayLike<number>} x
 * @param {ArrayLike<number>} y
 * @param {Int32Array} out  room for 2 × MAX_EDGES ids
 */
export function asterism(files, start, end, shown, weight, x, y, out) {
  let count = 0;
  for (let i = start; i < end; i++) if (shown[files[i]]) count++;
  const k = asterismSize(count);
  if (k < 2) return 0;

  let size = 0;
  for (let i = start; i < end; i++) {
    const f = files[i];
    if (!shown[f]) continue;
    const w = weight[f];
    if (size === k) {
      const lastW = pickedWeight[k - 1];
      if (w < lastW || (w === lastW && f > picked[k - 1])) continue;
      size--;
    }
    let j = size;
    while (j > 0 && (pickedWeight[j - 1] < w || (pickedWeight[j - 1] === w && picked[j - 1] > f))) {
      picked[j] = picked[j - 1];
      pickedWeight[j] = pickedWeight[j - 1];
      j--;
    }
    picked[j] = f;
    pickedWeight[j] = w;
    size++;
  }

  // Prim's algorithm, starting from the brightest star.
  for (let i = 0; i < size; i++) {
    joined[i] = 0;
    best[i] = Infinity;
    parent[i] = -1;
  }
  best[0] = 0;
  let edges = 0;
  for (let step = 0; step < size; step++) {
    let next = -1;
    for (let i = 0; i < size; i++) if (!joined[i] && (next < 0 || best[i] < best[next])) next = i;
    joined[next] = 1;
    if (parent[next] >= 0) {
      const a = picked[parent[next]];
      const b = picked[next];
      out[2 * edges] = Math.min(a, b);
      out[2 * edges + 1] = Math.max(a, b);
      edges++;
    }
    const nx = x[picked[next]];
    const ny = y[picked[next]];
    for (let i = 0; i < size; i++) {
      if (joined[i]) continue;
      const dx = x[picked[i]] - nx;
      const dy = y[picked[i]] - ny;
      const d = dx * dx + dy * dy;
      if (d < best[i]) {
        best[i] = d;
        parent[i] = next;
      }
    }
  }
  return edges;
}
