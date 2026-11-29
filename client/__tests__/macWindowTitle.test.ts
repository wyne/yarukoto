import { macWindowTitle } from '../src/components/MacWindowTitle';

jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { name: 'Yarukoto' } } }));
jest.mock('../modules/mac-menu/src/MacMenu', () => ({ __esModule: true, default: null }));
jest.mock('../src/data/TaskContext', () => ({ useTasks: jest.fn() }));

describe('macWindowTitle', () => {
  test('names the server after the app', () => {
    expect(macWindowTitle('server', 'https://tasks.example.com', 'Home')).toBe('Yarukoto — Home');
  });
  test('falls back to the host when the server has no name', () => {
    expect(macWindowTitle('server', 'https://tasks.example.com/', null)).toBe('Yarukoto — tasks.example.com');
  });
  test('is just the app away from a server', () => {
    expect(macWindowTitle('sample', '', null)).toBe('Yarukoto');
    expect(macWindowTitle('none', '', null)).toBe('Yarukoto');
  });
});
