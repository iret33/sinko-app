// What VoiceOver and TalkBack need from every control, checked in the source: each Pressable says what it is (accessibilityRole), each
// text input and icon-only button has a name, and the board's labels and the hero's clock stop growing before they are cut off. The design
// system (src/ui) gives its own controls their roles and names; this keeps the screens' own controls to the same rule.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const SRC = join(__dirname, '..', 'src');
const files = ['screens', 'ui'].flatMap((d) => readdirSync(join(SRC, d)).filter((f) => f.endsWith('.tsx')).map((f) => join(d, f)));
const source = (f: string) => readFileSync(join(SRC, f), 'utf8');

/** Each JSX element `<Tag ...>` in a file, with its props (up to the end of its opening tag). */
function elements(text: string, tag: string): string[] {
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

test.each(files)('%s: every Pressable says what it is', (f) => {
  elements(source(f), 'Pressable').forEach((el) => expect(el).toMatch(/accessibilityRole=/));
});

test.each(files)('%s: every text input has a name', (f) => {
  elements(source(f), 'TextInput').forEach((el) => expect(el).toMatch(/accessibilityLabel=|\{\.\.\.props\}/));
});

test.each(files)('%s: every icon-only button has a name', (f) => {
  elements(source(f), 'IconButton').forEach((el) => expect(el).toMatch(/\blabel=/));
});

test('the live board’s labels and the hero’s clock have a size limit', () => {
  const board = source('screens/LiveBoard.tsx');
  expect(elements(board, 'RNText').every((el) => /maxFontSizeMultiplier=/.test(el))).toBe(true);
  expect(elements(source('screens/Hero.tsx'), 'RNText').filter((el) => /hero-clock/.test(el)).every((el) => /maxFontSizeMultiplier=/.test(el))).toBe(true);
});
