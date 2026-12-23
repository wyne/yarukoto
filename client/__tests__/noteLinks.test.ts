import { noteLinks } from '../src/data/noteLinks';

describe('links in a note', () => {
  it('lists every kind of link once, by its label', () => {
    expect(noteLinks([
      '# [**The** plan](https://example.org/a "Title")',
      '- https://example.org/b and [again](https://example.org/a)',
      '[ref][id] <mailto:me@example.org>',
      '',
      '[id]: https://example.org/c',
    ].join('\n'))).toEqual([
      { label: 'The plan', url: 'https://example.org/a' },
      { label: 'https://example.org/b', url: 'https://example.org/b' },
      { label: 'ref', url: 'https://example.org/c' },
      { label: 'mailto:me@example.org', url: 'mailto:me@example.org' },
    ]);
  });

  it('leaves out code, images and addresses that are not web or mail', () => {
    expect(noteLinks('`https://a.example` ![x](https://b.example/i.png) [x](tel:123)\n\n```\nhttps://c.example\n```')).toEqual([]);
  });
});
