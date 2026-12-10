import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

/** Read one terminal line without echoing credentials, IDs or pasted text. */
export async function hidden(question, { input = process.stdin, output = process.stdout, trim = true } = {}) {
  if (!input.isTTY || !output.isTTY) return null;
  output.write(question);
  const discard = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const reader = createInterface({ input, output: discard, terminal: true });
  try {
    const value = await new Promise((resolve, reject) => {
      reader.once('line', resolve);
      reader.once('SIGINT', () => reject(new Error('interrupted')));
      reader.once('close', () => reject(new Error('input_closed')));
    });
    output.write('\n');
    return trim ? value.trim() : value;
  } finally { reader.close(); }
}
