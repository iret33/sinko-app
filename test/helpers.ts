// Shared by the tests: the fixtures copied from Sinko by `npm run sync-contract`, and the app's own source for the tests that read it.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

export const FIXTURES = join(__dirname, 'fixtures');

export function fixture<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(join(FIXTURES, name), 'utf8')) as T;
}

const SRC = join(__dirname, '..', 'src');

/** The .tsx files of these folders of src/, as paths from src/. */
export function sourceFiles(dirs: string[]): string[] {
  return dirs.flatMap((d) => readdirSync(join(SRC, d)).filter((f) => f.endsWith('.tsx')).map((f) => join(d, f)));
}

export function source(file: string): string {
  return readFileSync(join(SRC, file), 'utf8');
}

/** Each JSX element `<Tag ...>` in a file, with its props (up to the end of its opening tag). */
export function elements(text: string, tag: string): string[] {
  const out: string[] = [];
  const re = new RegExp('<' + tag + '[\\s>]', 'g');
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    let depth = 0, i = m.index + 1;
    for (; i < text.length; i++) {
      const ch = text[i];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
      else if (ch === '>' && depth === 0 && text[i - 1] !== '=') break;
    }
    out.push(text.slice(m.index, i + 1));
  }
  return out;
}
