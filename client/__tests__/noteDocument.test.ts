import { readNote, writeNote, type NoteRun } from '../src/data/noteDocument';

const visibleText = (runs: NoteRun[]) => runs.map(run => run.text).join('');

describe('formatted task notes', () => {
  test.each([
    '',
    '  Blank lines  \n\n\n🦊  \n',
    '#  Heading ###\r\n\r\n> 1. __one__ and *two*\r\n',
    '- [x] literal \\*stars\\* and __bold _nested_ words__',
    '~~~js\n**code**\n~~~\n\n    _indented_\n',
    '[**label**](<https://example.org/a(b)> "title") and ![image](photo.png)',
    'A [reference][id]\n\n[id]: https://example.com/\n',
    '<span>html</span>\n\n| A | B |\n| - | - |\n| x | y |',
    '``one ` two`` and ~~old~~ and ***both***',
    'a\n\r\nb\n',
  ])('keeps source when editing elsewhere in %j', source => {
    const doc = readNote(source);
    expect(writeNote(doc, doc.runs)).toBe(source);
    expect(writeNote(doc, [...doc.runs, { text: ' Added.' }])).toBe(source + ' Added.');
  });

  it('edits nested text while keeping delimiters, link destination and title', () => {
    const source = '##  Heading ##\n[__a _label_ here__](https://example.org/path "Title")';
    const doc = readNote(source);
    expect(visibleText(doc.runs)).toBe('Heading\na label here');
    expect(doc.runs[0].heading).toBe(2);
    const label = doc.runs.find(run => run.text === 'label')!;
    expect(label).toMatchObject({ bold: true, italic: true, link: true });
    label.text = 'new label';
    expect(writeNote(doc, doc.runs)).toBe(source.replace('label', 'new label'));
    label.italic = false;
    expect(writeNote(doc, doc.runs)).toBe(source.replace('_label_', 'new label'));
  });

  it('keeps image syntax and fenced text literal and styles inline code and strike', () => {
    const raw = '![**alt**](https://example.org/a)\n\n```\n**one**\n```';
    const doc = readNote('`**literal**` ~~two~~\n' + raw);
    expect(visibleText(doc.runs)).toBe('**literal** two\n' + raw);
    expect(doc.runs[0]).toMatchObject({ code: true });
    expect(doc.runs.find(run => run.text === 'two')?.strike).toBe(true);
  });

  it('keeps emphasis inside spaces and preserves the original line endings', () => {
    const doc = readNote('one\r\ntwo');
    expect(writeNote(doc, [{ text: ' one \n two ', bold: true }])).toBe(' **one** \r\n **two** ');
    expect(writeNote(doc, [{ text: ' ', italic: true }])).toBe(' ');
    expect(writeNote(doc, [{ text: 'both', bold: true, italic: true }])).toBe('***both***');
  });

  it('keeps a single style across a native span boundary', () => {
    const doc = readNote('__hello__');
    expect(writeNote(doc, [...doc.runs, { text: ' world ', bold: true }])).toBe('__hello world__ ');
  });

  // The web and Android editors give text typed at a heading's edge no origin.
  it.each([
    ['# Plan', 'Plan', '# My Plan'],
    ['> - ## Plan ##', 'Plan', '> - ## My Plan ##'],
    ['# A **b** c', 'b', '# A My **b** c'],
    ['# [a](https://example.org) more', ' more', '# [a](https://example.org)My  more'],
  ])('keeps %j one heading when typing beside a run', (source, next, expected) => {
    const doc = readNote(source);
    const runs = [...doc.runs];
    runs.splice(runs.findIndex(run => run.text === next), 0, { text: 'My ' });
    expect(writeNote(doc, runs)).toBe(expected);
  });

  it('leaves a line as text when a word from a heading lands in it', () => {
    const doc = readNote('# Plan\nbody');
    const plan = doc.runs[0];
    expect(plan).toMatchObject({ text: 'Plan', heading: 1 });
    expect(writeNote(doc, [...doc.runs, { ...plan, heading: 0 }])).toBe('# Plan\nbodyPlan');
  });

  it('merges styled words once nothing separates them', () => {
    for (const [source, expected] of [
      ['**a** **b**', '**ab**'], ['__a__ __b__', '__ab__'], ['~~a~~ ~~b~~', '~~ab~~'], ['`a` `b`', '`ab`'],
    ]) {
      const doc = readNote(source);
      expect(writeNote(doc, doc.runs.filter(run => run.text !== ' '))).toBe(expected);
    }
  });

  it('keeps bold outside inline code', () => {
    const doc = readNote('`one two`');
    const [run] = doc.runs;
    const markdown = writeNote(doc, [{ ...run, text: 'one ' }, { ...run, text: 'two', bold: true }]);
    expect(markdown).toBe('`one `**`two`**');
    expect(readNote(markdown).runs).toMatchObject([{ text: 'one ', code: true }, { text: 'two', code: true, bold: true }]);
  });

  it('swaps underscores for asterisks against a word', () => {
    const doc = readNote('a __b__ _c_');
    expect(writeNote(doc, [{ text: 'a' }, ...doc.runs.slice(1)])).toBe('a**b** _c_');
  });
});

test('an address written out is a link that stays exactly as typed', () => {
  const source = 'See https://example.org/a_b_c, <https://example.org> and www.example.org.\n[https://example.org/x](https://example.org/y) `https://example.org`';
  const doc = readNote(source);
  expect(doc.runs.filter(run => run.link).map(run => run.text)).toEqual([
    'https://example.org/a_b_c', 'https://example.org', 'www.example.org', 'https://example.org/x',
  ]);
  expect(writeNote(doc, doc.runs)).toBe(source);
  const edited = doc.runs.map(run => run.text === 'www.example.org' ? { ...run, text: 'www.example.com' } : run);
  expect(writeNote(doc, edited)).toBe(source.replace('www.example.org', 'www.example.com'));
});

test('a style over an address and the text touching it stays one pair of delimiters', () => {
  const doc = readNote('see (https://example.org/a) now');
  expect(writeNote(doc, doc.runs.map(run => ({ ...run, bold: true })))).toBe('**see (https://example.org/a) now**');
});
