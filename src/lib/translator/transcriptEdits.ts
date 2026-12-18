/** Levenshtein alignment. Ties prefer diagonal, then deletion, then insertion. */
export function transcriptEdits(reference: readonly string[], hypothesis: readonly string[]) {
  const size = hypothesis.length + 1;
  let previous = new Uint32Array(size * 3);
  let current = new Uint32Array(size * 3);
  for (let column = 1; column < size; column++) {
    previous[column * 3] = column;
    previous[column * 3 + 2] = column;
  }
  for (let row = 1; row <= reference.length; row++) {
    current[0] = row;
    current[1] = row;
    current[2] = 0;
    for (let column = 1; column < size; column++) {
      const index = column * 3;
      const diagonal = previous[index - 3] + Number(reference[row - 1] !== hypothesis[column - 1]);
      const deletion = previous[index] + 1;
      const insertion = current[index - 3] + 1;
      if (diagonal <= deletion && diagonal <= insertion) {
        current[index] = diagonal;
        current[index + 1] = previous[index - 2];
        current[index + 2] = previous[index - 1];
      } else if (deletion <= insertion) {
        current[index] = deletion;
        current[index + 1] = previous[index + 1] + 1;
        current[index + 2] = previous[index + 2];
      } else {
        current[index] = insertion;
        current[index + 1] = current[index - 2];
        current[index + 2] = current[index - 1] + 1;
      }
    }
    [current, previous] = [previous, current];
  }
  const [distance, deletions, insertions] = previous.subarray((size - 1) * 3);
  return { distance, deletions, insertions, substitutions: distance - deletions - insertions };
}
