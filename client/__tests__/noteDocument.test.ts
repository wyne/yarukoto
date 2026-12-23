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
});
