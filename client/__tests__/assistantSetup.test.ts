import { assistantSetup } from '../src/data/assistantSetup';

const values = (app: Parameters<typeof assistantSetup>[0]) =>
  assistantSetup(app, 'https://tasks.test/', 'yk_secret').map((step) => step.value);

test('Hermes gets a command without the token, then the token to paste', () => {
  expect(values('hermes')).toEqual(['hermes mcp add yarukoto --url https://tasks.test/mcp', 'yk_secret']);
});

test('Claude Code gets one command carrying the token', () => {
  expect(values('claude')).toEqual([
    'claude mcp add --transport http --scope user yarukoto https://tasks.test/mcp --header "Authorization: Bearer yk_secret"',
  ]);
});

test('any other client gets the address and the token', () => {
  expect(values('other')).toEqual(['https://tasks.test/mcp', 'yk_secret']);
});
