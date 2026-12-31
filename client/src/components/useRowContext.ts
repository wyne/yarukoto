import { DESKTOP_UI } from '../data/platform';
import { useScreenWidthSelector, useSidebar } from '../navigation/SidebarContext';

/**
 * Below this a row has no room to spell out a list name beside a title, and the
 * tags go with it — a phone in portrait is always under it, a tablet never is.
 */
const CONTEXT_WIDTH = 600;
/** The same limit beside a pinned touch sidebar, where a list this wide still reads well with both. */
const PINNED_CONTEXT_WIDTH = 500;

/**
 * How much of a task's context a row has room to show: see TaskRow's
 * `showContext`.
 *
 * The ladder is the same wherever rows appear, so it lives here rather than
 * being restated per screen. `reserved` is fixed furniture the surface adds that
 * a plain list row doesn't have — the calendar agenda's time column — which
 * comes off the width before it is judged, since those pixels are gone before
 * the title has had any.
 */
export function useRowContext(reserved = 0): true | 'tags' | 'count' {
  const { wide } = useSidebar();
  const roomy = useScreenWidthSelector(
    (width) => width - reserved >= (wide ? PINNED_CONTEXT_WIDTH : CONTEXT_WIDTH)
  );
  if (wide) return DESKTOP_UI || roomy || 'count';
  return roomy ? 'tags' : 'count';
}
