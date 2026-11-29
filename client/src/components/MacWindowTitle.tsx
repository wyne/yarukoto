import { useEffect } from 'react';
import Constants from 'expo-constants';
import MacMenu from '../../modules/mac-menu/src/MacMenu';
import { useTasks } from '../data/TaskContext';

/** The build's own name, so a development build still says which one it is. */
const APP_NAME = Constants.expoConfig?.name ?? 'Yarukoto';

/**
 * The Mac's title bar: the app, then the server it is showing.
 *
 * The server goes here rather than in the sidebar because the title bar is
 * always on screen, collapsed sidebar or not. Its name when the owner set one,
 * else its host. Away from a server there is nothing to add.
 */
export function macWindowTitle(mode: string, serverUrl: string, serverName: string | null): string {
  if (mode !== 'server') return APP_NAME;
  const server = serverName ?? serverUrl.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return server ? `${APP_NAME} — ${server}` : APP_NAME;
}

/** Keeps the window's title current. Rendered on the Mac only. */
export default function MacWindowTitle() {
  const { state, serverName } = useTasks();
  const title = macWindowTitle(state.mode, state.serverUrl, serverName);
  useEffect(() => {
    // A binary built before the call existed has no such function, and the
    // window keeps its default title rather than taking the app down.
    if (typeof MacMenu?.setWindowTitle !== 'function') return;
    MacMenu.setWindowTitle(title).catch(() => {});
  }, [title]);
  return null;
}
