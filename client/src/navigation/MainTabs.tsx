import React, { createContext, memo, useCallback, useContext, useDeferredValue, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { LayoutChangeEvent, PanResponder, Platform, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { BottomTabBar, BottomTabBarProps, createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  createNativeBottomTabNavigator,
  NativeBottomTabBarProps,
} from '@react-navigation/bottom-tabs/unstable';
import { NavigatorScreenParams, useIsFocused } from '@react-navigation/native';
import { makeStyles } from '../theme/styles';
import { useAccent, useColors } from '../theme/ThemeContext';
import { MainTabParamList } from './types';
import {
  DRAWER_CLOSE_EASING,
  DRAWER_CLOSE_MS,
  DRAWER_OPEN_EASING,
  DRAWER_OPEN_MS,
  DRAWER_PREMOUNTED,
  DESKTOP_LIST_MIN_WIDTH,
  DETAIL_COLUMN_WIDTH,
  SIDEBAR_RESIZABLE,
  SidebarProvider,
  useDrawerState,
  useSidebar,
  useSidebarCollapsed,
  useSidebarWidth,
} from './SidebarContext';
import { DetailProvider, useDetail, useDetailPlacement } from './DetailContext';
import { SelectionProvider, useSelectedIds } from './SelectionContext';
import Sidebar, { SIDEBAR_COLLAPSED_WIDTH, SIDEBAR_WIDTH, SidebarNavigationProps } from '../components/Sidebar';
import SidebarResizer from '../components/sidebar/SidebarResizer';
import { useSettled } from '../components/useWindowSelector';
import { closeOpenSwipeRow, swipeRowOpen } from '../components/SwipeableRow';
import { drawerSwipeClaimed } from './drawerSwipe';
import SidebarDrawer from '../components/SidebarDrawer';
import TaskDetailView from '../components/TaskDetailView';
import TaskDetailSheet from '../components/TaskDetailSheet';
import BulkActions from '../components/BulkActions';
import { DESKTOP_APP, DESKTOP_UI, FINE_POINTER, MAC, WINDOWS_APP } from '../data/platform';
import { SideGutterProvider } from '../components/SideGutter';
import UndoToast from '../components/UndoToast';
import DragOverlay from '../drag/DragOverlay';
import { useDragActive } from '../drag/DragContext';
import ServerSheet from '../components/pickers/ServerSheet';
import PairLinkHandler from './PairLinkHandler';
import JoinLinkHandler from './JoinLinkHandler';
import NavSheets from '../components/sidebar/NavSheets';
import TaskReminderNotifications from './TaskReminderNotifications';
import MenuCommands, { dispatchCommand } from './MenuCommands';
import TaskSwitcher from '../components/TaskSwitcher';
import TextSizeCommands from './TextSizeCommands';
import MacStatusMenu from './MacStatusMenu';
import WindowsTrayMenu from './WindowsTrayMenu';
import KeyCommandsView from '../../modules/mac-pointer/src/KeyCommandsView';
import ResizeCursorView from '../../modules/mac-pointer/src/ResizeCursorView';
import { anyLayerOpen } from '../components/openLayers';
import AllScreen from '../screens/AllScreen';
import InboxScreen from '../screens/InboxScreen';
import TodayScreen from '../screens/TodayScreen';
import CalendarScreen from '../screens/CalendarScreen';
import ActivityScreen from '../screens/ActivityScreen';
import HabitsScreen from '../screens/HabitsScreen';
import BrowseScreen from '../screens/BrowseScreen';
import TrashScreen from '../screens/TrashScreen';
import ArchiveScreen from '../screens/ArchiveScreen';
import TabMenus, { TabMenusHandle } from './TabMenus';
import NativeListNavigator, { NativeListStackParamList } from './NativeListNavigator';
import { IconCalendar, IconClock, IconHabit, IconSearch, IconStack } from '../icons/Icons';
import { androidMenuTabButton } from './AndroidMenuTabButton';
import { ANDROID_TAB_BAR_HEIGHT } from './nativeTabBarLayout';

const Tab = createBottomTabNavigator<MainTabParamList>();
type NativeMainTabParamList = {
  ListsTab: NavigatorScreenParams<NativeListStackParamList> | undefined;
  TodayTab: undefined;
  CalendarTab: undefined;
  HabitsTab: undefined;
  BrowseTab: undefined;
};
const AndroidTab = createBottomTabNavigator<NativeMainTabParamList>();
const NativeTab = Platform.OS === 'ios'
  ? createNativeBottomTabNavigator<NativeMainTabParamList>()
  : null;

/**
 * Web keeps the app's full sidebar navigation. Native uses UIKit/Android native
 * tabs below and mounts the same sidebar separately as its secondary drawer.
 */
function TabBar(props: BottomTabBarProps) {
  const styles = useStyles();
  const { wide, railOnly } = useSidebar();
  // A rail-only window has both: the rail, and the full sidebar to open over it.
  if (wide) {
    return (
      <>
        {/* Its edge drags only where there is room to widen it; a rail-only window has none. */}
        {SIDEBAR_RESIZABLE && !railOnly ? (
          <View style={styles.pinnedSidebar}>
            <Sidebar {...props} />
            <SidebarResizer />
          </View>
        ) : (
          <Sidebar {...props} />
        )}
        {railOnly && <SidebarDrawer {...props} />}
      </>
    );
  }
  return <SidebarDrawer {...props} />;
}

/**
 * Sideways travel before the drag becomes the drawer's, and the vertical travel
 * that gives up on it first.
 *
 * The fail is deliberately the smaller of the two, which is what makes the drag
 * have to be plainly sideways: at forty-five degrees the vertical reaches 15
 * before the horizontal reaches 20, so a list dragged on the diagonal scrolls,
 * as it should. Only a drag that stays near the horizontal ever takes the nav.
 */
const SWIPE_ACTIVATE_X = 20;
const SWIPE_FAIL_Y = 15;
/** Rightward points per second that open the drawer however far it has come. */
const SWIPE_FLING = 350;

/**
 * Phones only, because they are where there is anything to drag.
 *
 * The drawer is always mounted there, so the panel is already off screen waiting
 * and follows the finger from the first pixel. On the web it is a Modal that is
 * not presented until it opens — a swipe would pull on nothing, then have a modal
 * appear part-way through.
 *
 * Not the Mac, which is iOS too: a click-and-drag rightward there is how a row
 * is carried, and the menu button and View ▸ Toggle Sidebar already open it.
 */
const SWIPE_TO_OPEN = DRAWER_PREMOUNTED && !MAC;
const DETAIL_COLUMN_MIN_WIDTH = 320;
const DETAIL_RESIZER_WIDTH = 11;
/** Width of the task panel that slides over a narrow desktop window's list. */
const SLIDE_OVER_WIDTH = 420;
/** Below this the slide-over takes the whole window: a strip of list beside it is too thin to read or aim at. */
const SLIDE_OVER_FULL_BELOW = 560;

export default function MainTabs() {
  return (
    <DetailProvider>
      {/* Inside, because a task column is part of what the sidebar has to make room for. */}
      <SidebarProvider>
        <SelectionProvider>
          <Layout />
        </SelectionProvider>
      </SidebarProvider>
    </DetailProvider>
  );
}

/**
 * Wide: [sidebar | list | detail] — the detail column sits beside the list rather
 * than covering it. Narrow on the desktop: the same pane, slid over the list.
 * Narrow on a phone: the detail rendered as a pull-up sheet.
 */
function Layout() {
  const styles = useStyles();
  const { wide, openDrawer, drawerProgress, serverOpen, serverPairCode, closeServer } = useSidebar();
  const collapsed = useSidebarCollapsed();
  const { width: fullSidebarWidth } = useSidebarWidth();
  const { openTaskId, closeTask } = useDetail();
  const { selectedIds } = useSelectedIds();
  /**
   * The task the pane is showing, which trails the one that is open.
   *
   * Each task gets a pane of its own (the `key` below), so its drafts and open
   * pickers can't leak into the next — and building one is the most expensive
   * thing a key press in the list can ask for. Deferred, React moves the cursor
   * first and builds the pane after, and drops a pane it is half-way through
   * when another ↑ or ↓ arrives: holding the key runs down the list, and the
   * pane lands on wherever it stops.
   */
  const paneTaskId = useDeferredValue(openTaskId);
  // The row's width, read by the detail column's clamp. A ref: it changes on every
  // frame of a window resize, and as state it re-rendered this whole layout, and
  // every sheet mounted in it, each time.
  const rowWidth = useRef(0);
  // The slide-over is the one thing drawn from it, so only an open one redraws.
  const [, redrawSlideOver] = useReducer((n: number) => n + 1, 0);
  const slideOverOpen = useRef(false);
  /**
   * The width the pinned sidebar takes from the row, which the list and a task
   * column then share. A ref as well, for the clamp and the layout handler.
   */
  const sidebarWidth = wide ? (collapsed ? SIDEBAR_COLLAPSED_WIDTH : fullSidebarWidth) : 0;
  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;
  /**
   * The widest sidebar the row last had room for beside a readable list and the
   * narrowest task column. A ref, read against the sidebar's width at render;
   * the state beside it only records which side of that width the room is on,
   * so a window resize re-renders the layout when it crosses it and not on
   * every frame. Dragging the sidebar re-renders the layout anyway.
   */
  const sidebarRoom = useRef(Infinity);
  const [, setSidebarFits] = useState(true);
  const [detailColumnWidth, setDetailColumnWidth] = useState(DETAIL_COLUMN_WIDTH);
  const detailColumnWidthRef = useRef(detailColumnWidth);
  const resizeStartWidth = useRef(detailColumnWidth);

  // A selection takes the column over: the actions apply to several tasks, so
  // showing one task's detail beside them would only mislead about what the next
  // click is going to change.
  const placement = useDetailPlacement();
  // A screen with no tasks on it (Habits) shows neither the task nor the
  // selection's actions; both come back with the list.
  const hidden = placement === 'none';
  const bulk = DESKTOP_UI && selectedIds.length > 0 && !hidden;
  /**
   * A screen can ask for the task over it even with room for a column: Plan's
   * day columns are sized to the width they have, and a column opening beside
   * them would squeeze and reflow every one of them. Desktop only; a tablet's
   * column is the only pane it has that isn't a sheet.
   */
  const overlay = placement === 'over' && DESKTOP_UI;
  /**
   * A desktop window keeps its sidebar pinned however narrow it gets, at least
   * as a rail, so being `wide` does not mean there is room for a column too.
   * When the list beside one would drop below the width it reads at, the task
   * comes over the list instead, as it does over Plan, and the list keeps its
   * width.
   */
  const cramped = wide && FINE_POINTER && sidebarWidth > sidebarRoom.current;
  const showPane = wide && !cramped && !hidden && (bulk || (!!openTaskId && !overlay));
  /**
   * A desktop window without room for the column still has a pointer: a sheet
   * pulled up from the bottom edge, with only a grabber to put it away, is a
   * phone's shape. So the pane comes over the list from the right instead, as
   * the very same view — its Close button, and Tab and Escape, come with it —
   * and a click on the dimmed list beside it closes it.
   *
   * Decided by the pointer, as popovers are (`useDesktopPresentation`): a
   * touch-screen browser is a phone's, and keeps the sheet.
   */
  const slideOver =
    ((!wide && FINE_POINTER) || (wide && (overlay || cramped))) && !bulk && !hidden && !!openTaskId;
  slideOverOpen.current = slideOver;
  /**
   * Escape closes the task over a screen that has no list to hand the key to.
   * Over a list, the list's own Escape (`deselect`) already closes it and keeps
   * the row marked, so this stands down there. A dialog or popover over the task
   * keeps its own Escape. The Mac hears the key through PaneEscape.
   */
  useEffect(() => {
    if (Platform.OS !== 'web' || !slideOver || !overlay) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || anyLayerOpen() || document.querySelector('[aria-modal="true"]')) return;
      closeTask();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [slideOver, overlay, closeTask]);

  const clampDetailColumnWidth = useCallback(
    (width: number) => {
      const max = rowWidth.current
        ? Math.max(
            DETAIL_COLUMN_MIN_WIDTH,
            rowWidth.current - sidebarWidthRef.current - DESKTOP_LIST_MIN_WIDTH - DETAIL_RESIZER_WIDTH
          )
        : DETAIL_COLUMN_WIDTH;
      return Math.min(Math.max(width, DETAIL_COLUMN_MIN_WIDTH), max);
    },
    []
  );
  const setClampedDetailColumnWidth = useCallback(
    (width: number) => {
      const next = clampDetailColumnWidth(width);
      detailColumnWidthRef.current = next;
      setDetailColumnWidth(next);
    },
    [clampDetailColumnWidth]
  );
  const detailResizePan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => DESKTOP_UI,
        onMoveShouldSetPanResponder: () => DESKTOP_UI,
        onPanResponderGrant: () => {
          resizeStartWidth.current = detailColumnWidthRef.current;
        },
        onPanResponderMove: (_event, gesture) => {
          setClampedDetailColumnWidth(resizeStartWidth.current - gesture.dx);
        },
      }),
    [setClampedDetailColumnWidth]
  );
  const handleRowLayout = useCallback((event: LayoutChangeEvent) => {
    const nextWidth = event.nativeEvent.layout.width;
    rowWidth.current = nextWidth;
    if (slideOverOpen.current) redrawSlideOver();
    if (!DESKTOP_UI) return;
    const room = nextWidth - DESKTOP_LIST_MIN_WIDTH - DETAIL_RESIZER_WIDTH - DETAIL_COLUMN_MIN_WIDTH;
    sidebarRoom.current = room;
    setSidebarFits(room >= sidebarWidthRef.current);
    const max = Math.max(
      DETAIL_COLUMN_MIN_WIDTH,
      nextWidth - sidebarWidthRef.current - DESKTOP_LIST_MIN_WIDTH - DETAIL_RESIZER_WIDTH
    );
    if (detailColumnWidthRef.current > max) {
      detailColumnWidthRef.current = max;
      setDetailColumnWidth(max);
    }
  }, []);

  const insets = useSafeAreaInsets();
  // Each side inset belongs to whichever pane is at that edge of the window.
  const listInsets = useMemo(
    () => ({ ...insets, left: wide ? 0 : insets.left, right: showPane ? 0 : insets.right }),
    [insets, wide, showPane]
  );

  return (
    <View style={styles.row} onLayout={handleRowLayout}>
      <AndroidDrawerHost>
        <SideGutterProvider wide={wide}>
          <DrawerSwipeArea>
            <SafeAreaInsetsContext.Provider value={listInsets}>
              <Tabs />
              <UndoToast />
              {/* No column to give them, so the actions float over the list instead. */}
              {bulk && (!wide || cramped) && <BulkActions variant="bar" />}
            </SafeAreaInsetsContext.Provider>
          </DrawerSwipeArea>
          {showPane && (
            <>
              {DESKTOP_UI && (
                <ResizeCursorView
                  style={styles.detailResizer}
                  accessibilityRole="adjustable"
                  accessibilityLabel="Resize task pane"
                  {...detailResizePan.panHandlers}
                >
                  <View style={styles.detailResizerLine} />
                </ResizeCursorView>
              )}
              <View
                style={[
                  styles.detailColumn,
                  !DESKTOP_UI && styles.detailColumnBorder,
                  // Wider by the inset rather than squeezed by it.
                  !DESKTOP_UI && { width: DETAIL_COLUMN_WIDTH + insets.right, paddingRight: insets.right },
                  // Clamped here as well as on resize: the sidebar widening takes from
                  // the same row without the row's own width changing.
                  DESKTOP_UI && { width: clampDetailColumnWidth(detailColumnWidth) },
                ]}
              >
                <PaneEscape onClose={closeTask}>
                  {bulk || !openTaskId ? (
                    <BulkActions variant="pane" />
                  ) : (
                    // Opening from nothing has no earlier pane to keep showing.
                    <TaskDetailView
                      key={paneTaskId ?? openTaskId}
                      taskId={paneTaskId ?? openTaskId}
                      onClose={closeTask}
                      variant="pane"
                    />
                  )}
                </PaneEscape>
              </View>
            </>
          )}
        </SideGutterProvider>
        {slideOver && (
          <View style={styles.slideOverRoot}>
            <Pressable
              style={[StyleSheet.absoluteFill, styles.slideOverScrim]}
              onPress={closeTask}
              accessibilityLabel="Close task"
            />
            <View
              style={[
                styles.slideOverPanel,
                {
                  width:
                    rowWidth.current && rowWidth.current < SLIDE_OVER_FULL_BELOW ? rowWidth.current : SLIDE_OVER_WIDTH,
                },
              ]}
            >
              <PaneEscape onClose={closeTask}>
                <TaskDetailView
                  key={paneTaskId ?? openTaskId}
                  taskId={paneTaskId ?? openTaskId}
                  onClose={closeTask}
                  variant="pane"
                />
              </PaneEscape>
            </View>
          </View>
        )}
      </AndroidDrawerHost>
      {!wide && !FINE_POINTER && <TaskDetailSheet />}
      <ServerSheet visible={serverOpen} onClose={closeServer} pairCode={serverPairCode} />
      <PairLinkHandler />
      <JoinLinkHandler />
      <NavSheets />
      <DragOverlay />
      <TaskReminderNotifications />
      <MenuCommands />
      {DESKTOP_APP && <TextSizeCommands />}
      {DESKTOP_APP && <TaskSwitcher />}
      {MAC && <MacStatusMenu />}
      {WINDOWS_APP && <WindowsTrayMenu />}
    </View>
  );
}

/**
 * Escape from a field in the pane beside the list, on the Mac: backs out the
 * same step Escape in the list does (see `deselect`), so typing in a note and
 * pressing Escape closes the task with its row still marked in the list.
 *
 * Not focusable, so it only hears the key while something inside the pane has
 * focus; the list's own Escape covers the rest. Popovers opened from the pane
 * are modals with their own Escape, and keep it.
 */
function PaneEscape({ onClose, children }: { onClose: () => void; children: React.ReactNode }) {
  const styles = useStyles();
  if (!MAC) return <>{children}</>;
  return (
    <KeyCommandsView
      style={styles.flex}
      keys={['escape']}
      onKeyCommand={() => {
        if (anyLayerOpen()) return;
        // A screen without a task list (Calendar, Browse) has no cursor to keep.
        if (!dispatchCommand('deselect')) onClose();
      }}
    >
      {children}
    </KeyCommandsView>
  );
}

/**
 * Holds the swipe-to-open-drawer gesture, and nothing else.
 *
 * Its own component so that standing the gesture down costs one render of a
 * wrapper rather than one of the whole layout: `children` arrives as an element
 * that has not changed, so the tab tree under it is not re-rendered when a drag
 * starts.
 */
function DrawerSwipeArea({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  const { drawerOpen } = useDrawerState();
  const { wide, openDrawer, drawerProgress } = useSidebar();
  // A task being carried across the screen is the same rightward motion this
  // gesture is looking for, and gesture-handler cancels the touches under a
  // recognizer it activates (cancelsTouchesInView, on by default) — which
  // reaches the drag's pan responder as a termination and drops the task.
  // Blocking the *effect* in the callbacks below is not enough for that: the
  // recognizer still won the touch. So while a drag is in flight there is no
  // recognizer to win it.
  const dragging = useDragActive();

  /** Set for the length of a swipe something nearer the finger has a claim on. */
  const blocked = useSharedValue(false);

  /**
   * Swipe right anywhere in the app to pull the drawer out.
   *
   * Anywhere rather than from the edge, because rightward is free: a row swipes
   * left to reveal its actions and nothing swipes right, so the whole list is an
   * unclaimed surface for it. An edge strip was the cautious version of this and
   * it was hard to hit — a gesture you have to aim for is one you stop using.
   *
   * A screen whose own content is dragged rightward takes it back for as long as
   * it is in front — see `useClaimDrawerSwipe`. Being the whole screen is what
   * makes the gesture findable and also what makes it collide.
   *
   * The detector has to be out here rather than on the drawer. On iOS that is in
   * a window of its own, and a separate window cannot pass a touch it does not
   * want back to the app beneath it, so a catcher over there would swallow
   * whatever it covered. In the app's own tree gesture-handler can arbitrate,
   * which is what leaves scrolling and tapping alone.
   */
  const swipeOpen = Gesture.Pan()
    // Nothing to do about an open drawer: it covers this area from outside it,
    // so its touches never reach this detector.
    .enabled(SWIPE_TO_OPEN && !wide && !dragging)
    // Rightward only, so a row's own leftward swipe is never in the running.
    .activeOffsetX(SWIPE_ACTIVATE_X)
    .failOffsetY([-SWIPE_FAIL_Y, SWIPE_FAIL_Y])
    .onStart(() => {
      // A rightward drag is also how an open row is shut, and that reading wins
      // — it is the nearer thing to the finger. Do it here rather than leave the
      // two gestures to fight over the touch, since this one may well have taken
      // it already. The screen in front gets the same right of way.
      blocked.value = swipeRowOpen.value || drawerSwipeClaimed.value;
      if (swipeRowOpen.value) scheduleOnRN(closeOpenSwipeRow);
    })
    .onUpdate((e) => {
      if (blocked.value) return;
      drawerProgress.value = Math.min(1, Math.max(0, e.translationX / SIDEBAR_WIDTH));
    })
    .onEnd((e) => {
      if (blocked.value) return;
      // A flick opens it from anywhere; otherwise it goes wherever it is nearer.
      const opening = e.velocityX > SWIPE_FLING || (e.velocityX >= 0 && drawerProgress.value > 0.5);
      if (opening) {
        drawerProgress.value = withTiming(1, {
          duration: DRAWER_OPEN_MS * (1 - drawerProgress.value),
          easing: DRAWER_OPEN_EASING,
        });
        // The drawer was never open as far as React knows, so this is what makes
        // it real — and what hands the panel its own interactivity back.
        scheduleOnRN(openDrawer);
        return;
      }
      // Abandoned. Nothing in React changed, so nothing else will put it back.
      drawerProgress.value = withTiming(0, {
        duration: DRAWER_CLOSE_MS * drawerProgress.value,
        easing: DRAWER_CLOSE_EASING,
      });
    });

  return (
    <GestureDetector gesture={swipeOpen}>
      {/* Android only: a screen reader stays out of the app while the drawer covers it. */}
      <View style={styles.flex} importantForAccessibility={drawerOpen ? 'no-hide-descendants' : 'auto'}>
        {children}
      </View>
    </GestureDetector>
  );
}

const PublishNavigationContext = createContext<(props: SidebarNavigationProps) => void>(() => {});

/**
 * Android only: draws the drawer over the whole layout.
 *
 * The drawer navigates with the tab navigator's own state, but drawn inside the
 * navigator it would sit under the undo toast and the selection bar, and inside
 * the swipe area, whose gesture would then fight the drawer's own. So the
 * navigator hands its state out here, and the drawer is drawn last.
 */
function AndroidDrawerHost({ children }: { children: React.ReactNode }) {
  const { wide, railOnly } = useSidebar();
  const [props, publish] = useState<SidebarNavigationProps | null>(null);
  const drawer = useSettled(!wide || railOnly);

  return (
    <PublishNavigationContext.Provider value={publish}>
      {children}
      {Platform.OS === 'android' && drawer && props && <SidebarDrawer {...props} />}
    </PublishNavigationContext.Provider>
  );
}

function PublishNavigation({ state, navigation }: SidebarNavigationProps) {
  const publish = useContext(PublishNavigationContext);
  useEffect(() => {
    publish({ state, navigation } as SidebarNavigationProps);
  }, [publish, state, navigation]);
  return null;
}

/**
 * Memoized, with no props, so only what it reads itself can re-render it. The
 * layout above re-renders whenever a different task is opened, and the whole
 * navigator would otherwise go with it.
 */
const Tabs = memo(function Tabs() {
  const { wide } = useSidebar();

  if (Platform.OS === 'ios') return <NativeTabs />;
  if (Platform.OS === 'android') return <AndroidTabs />;

  // Labels and icons live in Sidebar, which is the only thing rendering the tab
  // list; `title` is kept because React Navigation uses it for the web page title.
  return (
    <Tab.Navigator
      tabBar={(props) => <TabBar {...props} />}
      /**
       * Web only. Every view has a URL (see App.tsx), but the browser only gains a
       * history entry for one if this navigator's own history grows with it — under
       * the default 'firstRoute' it never does, so Back would jump to All from
       * wherever you were and then leave the app. 'fullHistory' keeps repeat visits
       * distinct as well, which plain 'history' de-duplicates: with that, going All →
       * Today → All and pressing Back skips over the Today you just came from.
       *
       * Native keeps 'firstRoute': there, back is the Android system button, and
       * retracing a long trail of views before it exits isn't what that button means.
       */
      backBehavior={Platform.OS === 'web' ? 'fullHistory' : 'firstRoute'}
      screenOptions={{
        headerShown: false,
        tabBarPosition: wide ? 'left' : 'bottom',
      }}
    >
      <Tab.Screen name="AllTab" component={AllScreen} options={{ title: 'All' }} />
      <Tab.Screen name="InboxTab" component={InboxScreen} options={{ title: 'Inbox' }} />
      <Tab.Screen name="TodayTab" component={TodayScreen} options={{ title: 'Agenda' }} />
      <Tab.Screen name="CalendarTab" component={CalendarScreen} options={{ title: 'Plan' }} />
      <Tab.Screen name="HabitsTab" component={HabitsScreen} options={{ title: 'Habits' }} />
      <Tab.Screen name="ActivityTab" component={ActivityScreen} options={{ title: 'Activity' }} />
      <Tab.Screen name="BrowseTab" component={BrowseScreen} options={{ title: 'Search' }} />
      <Tab.Screen name="TrashTab" component={TrashScreen} options={{ title: 'Trash' }} />
      <Tab.Screen name="ArchiveTab" component={ArchiveScreen} options={{ title: 'Archive' }} />
    </Tab.Navigator>
  );
});

function AndroidTabs() {
  const styles = useStyles();
  const { wide } = useSidebar();
  const { selectedIds } = useSelectedIds();
  const accent = useAccent();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const barHidden = selectedIds.length > 0;

  return (
    <AndroidTab.Navigator
      initialRouteName="ListsTab"
      backBehavior="firstRoute"
      layout={({ children, state, navigation }) => (
        <>
          {children}
          <PublishNavigation state={state} navigation={navigation} />
        </>
      )}
      screenLayout={insetTabLayout}
      tabBar={(props) => {
        if (wide) return <Sidebar {...props} />;
        return barHidden ? null : <BottomTabBar {...props} />;
      }}
      screenOptions={{
        headerShown: false,
        tabBarPosition: wide ? 'left' : 'bottom',
        tabBarActiveTintColor: accent,
        tabBarInactiveTintColor: colors.textTertiary,
        tabBarLabelPosition: 'below-icon',
        tabBarLabelStyle: styles.androidTabLabel,
        tabBarStyle: [
          styles.androidTabBar,
          {
            height: ANDROID_TAB_BAR_HEIGHT + insets.bottom,
            paddingBottom: Math.max(8, insets.bottom),
          },
        ],
        tabBarItemStyle: styles.androidTabItem,
      }}
    >
      <AndroidTab.Screen
        name="ListsTab"
        component={NativeListNavigator}
        options={{
          title: 'Lists',
          tabBarLabel: 'Lists',
          tabBarButton: (props) => androidMenuTabButton('ListsTab', props),
          tabBarIcon: ({ color, size }) => <IconStack size={size} color={color} strokeWidth={1.8} />,
        }}
      />
      <AndroidTab.Screen
        name="TodayTab"
        component={TodayScreen}
        options={{
          title: 'Agenda',
          tabBarLabel: 'Agenda',
          tabBarButton: (props) => androidMenuTabButton('TodayTab', props),
          tabBarIcon: ({ color, size }) => <IconClock size={size} color={color} strokeWidth={1.8} />,
        }}
      />
      <AndroidTab.Screen
        name="CalendarTab"
        component={CalendarScreen}
        options={{
          title: 'Plan',
          tabBarLabel: 'Plan',
          tabBarIcon: ({ color, size }) => <IconCalendar size={size} color={color} strokeWidth={1.8} />,
        }}
      />
      <AndroidTab.Screen
        name="HabitsTab"
        component={HabitsScreen}
        options={{
          title: 'Habits',
          tabBarLabel: 'Habits',
          tabBarIcon: ({ color, size }) => <IconHabit size={size} color={color} strokeWidth={1.8} />,
        }}
      />
      <AndroidTab.Screen
        name="BrowseTab"
        component={BrowseScreen}
        options={{
          title: 'Search',
          tabBarLabel: 'Search',
          tabBarIcon: ({ color, size }) => <IconSearch size={size} color={color} strokeWidth={1.8} />,
        }}
      />
    </AndroidTab.Navigator>
  );
}

function NativeTabs() {
  const { wide } = useSidebar();
  const { selectedIds } = useSelectedIds();
  const accent = useAccent();
  const Tabs = NativeTab;
  const menus = useRef<TabMenusHandle>(null);

  if (!Tabs) return null;

  return (
    <Tabs.Navigator
      initialRouteName="ListsTab"
      backBehavior="firstRoute"
      layout={({ children, state, navigation }) => (
        <NativeTabsLayout state={state} navigation={navigation} menus={menus}>
          {children}
        </NativeTabsLayout>
      )}
      screenLayout={MAC ? macTabLayout : insetTabLayout}
      screenListeners={({ route, navigation }) => ({
        // A tab on screen that the app doesn't think is selected: see TabMenus.
        transitionEnd: ({ data }: { data: { closing: boolean } }) => {
          const { routes, index } = navigation.getState();
          if (!data.closing && routes[index].key !== route.key) void menus.current?.syncSelection();
        },
      })}
      screenOptions={{
        headerShown: false,
        // Mac only: a tab is built the first time it's chosen. See `macTabLayout`.
        lazy: MAC,
        tabBarActiveTintColor: accent,
        tabBarControllerMode: 'tabBar',
        tabBarMinimizeBehavior: 'none',
        // Never on the Mac: its narrow navigation is the drawer, as on the web. See FLOATING_TAB_BAR.
        tabBarStyle: { display: wide || MAC || selectedIds.length > 0 ? 'none' : 'flex' },
      }}
    >
      <Tabs.Screen
        name="ListsTab"
        component={NativeListNavigator}
        options={{
          title: 'Lists',
          tabBarLabel: 'Lists',
          tabBarIcon: Platform.OS === 'ios'
            ? ({ focused }) => ({
                type: 'sfSymbol',
                name: focused ? 'checkmark.square.fill' : 'checkmark.square',
              })
            : undefined,
        }}
      />
      <Tabs.Screen
        name="TodayTab"
        component={TodayScreen}
        options={{
          title: 'Agenda',
          tabBarLabel: 'Agenda',
          tabBarIcon: Platform.OS === 'ios'
            ? ({ focused }) => ({ type: 'sfSymbol', name: focused ? 'clock.fill' : 'clock' })
            : undefined,
        }}
      />
      <Tabs.Screen
        name="CalendarTab"
        component={CalendarScreen}
        options={{
          title: 'Plan',
          tabBarLabel: 'Plan',
          tabBarIcon: Platform.OS === 'ios'
            ? { type: 'sfSymbol', name: 'calendar' }
            : undefined,
        }}
      />
      <Tabs.Screen
        name="HabitsTab"
        component={HabitsScreen}
        options={{
          title: 'Habits',
          tabBarLabel: 'Habits',
          tabBarIcon: Platform.OS === 'ios'
            ? ({ focused }) => ({ type: 'sfSymbol', name: focused ? 'checkmark.circle.fill' : 'checkmark.circle' })
            : undefined,
        }}
      />
      <Tabs.Screen
        name="BrowseTab"
        component={BrowseScreen}
        options={{
          title: 'Search',
          tabBarLabel: 'Search',
          tabBarIcon: Platform.OS === 'ios'
            ? { type: 'sfSymbol', name: 'magnifyingglass' }
            : undefined,
        }}
      />
    </Tabs.Navigator>
  );
}

/**
 * Keeps every tab clear of the system's side insets, in the one place all of
 * them pass through.
 *
 * The two sides are not alike: an iPhone Duo keeps its clock, camera and, when
 * folded, the tab bar in a strip down the right edge. The padding goes inside
 * the navigator so the bar itself stays in that strip.
 */
const insetTabLayout = ({ children }: { children: React.ReactElement }) => <InsetTab>{children}</InsetTab>;

function InsetTab({ children }: { children: React.ReactNode }) {
  const styles = useStyles();
  const { left, right } = useSafeAreaInsets();
  return <View style={[styles.insetTab, { paddingLeft: left, paddingRight: right }]}>{children}</View>;
}

/**
 * Mac only: a tab that isn't in front is `display: 'none'`.
 *
 * UIKit's tab controller keeps every tab mounted, and React lays every one of
 * them out: on a phone that only happens on rotation, but a Mac window is resized
 * by the frame, and each frame laid out and mounted all five tabs — the calendar
 * and its month grid included — to show one. Hidden this way a tab keeps its
 * state but drops out of layout and the view hierarchy, and is built again from
 * that state when it comes back to the front.
 */
const macTabLayout = ({ children }: { children: React.ReactElement }) => <MacTab>{children}</MacTab>;

function MacTab({ children }: { children: React.ReactNode }) {
  const focused = useIsFocused();
  return <View style={focused ? macTabStyles.shown : macTabStyles.hidden}>{children}</View>;
}

const macTabStyles = StyleSheet.create({
  shown: { flex: 1 },
  hidden: { flex: 1, display: 'none' },
});

function NativeTabsLayout({
  children,
  state,
  navigation,
  menus,
}: Pick<NativeBottomTabBarProps, 'state' | 'navigation'> & {
  children: React.ReactNode;
  menus: React.Ref<TabMenusHandle>;
}) {
  const styles = useStyles();
  const { wide, railOnly } = useSidebar();
  // A second, hidden copy of the whole sidebar: built or torn down once a resize is over, not during it.
  const drawer = useSettled(!wide || railOnly);

  return (
    <View style={styles.nativeNavRow}>
      {wide && <Sidebar state={state} navigation={navigation} />}
      <View style={styles.flex}>{children}</View>
      {!wide && !MAC && <TabMenus ref={menus} state={state} navigation={navigation} />}
      {drawer && <SidebarDrawer state={state} navigation={navigation} />}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  row: {
    flex: 1,
    flexDirection: 'row',
  },
  flex: {
    flex: 1,
    minWidth: 0,
  },
  insetTab: {
    flex: 1,
    backgroundColor: c.screenBg,
  },
  nativeNavRow: {
    flex: 1,
    flexDirection: 'row',
  },
  androidTabBar: {
    paddingTop: 7,
    borderTopWidth: 1,
    borderTopColor: c.border,
    backgroundColor: c.surface,
    shadowColor: c.shadow,
    shadowOpacity: c.shadowOpacity,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -2 },
    elevation: 14,
  },
  androidTabItem: {
    paddingTop: 4,
  },
  androidTabLabel: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0,
  },
  detailColumn: {
    width: DETAIL_COLUMN_WIDTH,
    flexGrow: 0,
    flexShrink: 0,
    backgroundColor: c.screenBg,
  },
  detailColumnBorder: {
    borderLeftWidth: 1,
    borderLeftColor: c.border,
  },
  /** Positions the sidebar's drag handle over its own right edge. */
  pinnedSidebar: {
    flexGrow: 0,
    flexShrink: 0,
  },
  detailResizer: {
    width: DETAIL_RESIZER_WIDTH,
    flexGrow: 0,
    flexShrink: 0,
    alignItems: 'center',
    backgroundColor: c.screenBg,
    ...({ cursor: 'col-resize', userSelect: 'none' } as object),
  },
  detailResizerLine: {
    width: 1,
    flex: 1,
    backgroundColor: c.border,
  },
  slideOverRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  slideOverScrim: {
    backgroundColor: c.scrim,
    opacity: c.scrimOpacity,
  },
  slideOverPanel: {
    height: '100%',
    backgroundColor: c.screenBg,
    borderLeftWidth: 1,
    borderLeftColor: c.border,
    boxShadow: `-12px 0 32px ${c.shadow}${c.shadowOpacity ? '33' : '00'}`,
  },
}));
