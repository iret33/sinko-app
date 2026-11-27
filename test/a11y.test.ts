// What VoiceOver and TalkBack need from every control, checked in the source: each Pressable says what it is (accessibilityRole), each
// text input and icon-only button has a name, and the board's labels and the hero's clock stop growing before they are cut off. The design
// system (src/ui) gives its own controls their roles and names; this keeps the screens' own controls to the same rule.
import { elements, source, sourceFiles } from './helpers';

const files = sourceFiles(['screens', 'ui']);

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
