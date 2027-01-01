import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import Pressable from '../HoverPressable';
import Sheet, { useDesktopPresentation } from '../Sheet';
import SyncIndicator from '../SyncIndicator';
import { IconPeople, IconPerson, IconServer, IconSettings } from '../../icons/Icons';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { useAccent, useColors } from '../../theme/ThemeContext';
import { useHoverBg } from '../../theme/hover';
import { useSyncStatus, useTasks } from '../../data/TaskContext';
import { lastSyncedLabel } from '../../data/dateUtils';
import { MAC } from '../../data/platform';
import AccountPane from '../settings/AccountPane';
import AssistantPane from '../settings/AssistantPane';
import AddDevicePane, { ApproveFor } from '../settings/AddDevicePane';
import {
  AppearanceGroup,
  HelpGroup,
  MacAppGroup,
  UpdateAvailableGroup,
  UpdatesGroup,
  VersionFooter,
  WindowsAppGroup,
} from '../settings/GeneralPane';
import { DevicesPane, PeoplePane } from '../settings/HouseholdPanes';
import ServerPane, { LeaveGroup } from '../settings/ServerPane';
import { Group, Note, PAGE_GAP, Row } from '../settings/parts';
import { useHouseholdAdmin } from '../settings/useHouseholdAdmin';
import { useWindowSizeWhile } from '../useWindowSelector';

/** As in ListPickerSheet: how tall the sheet may grow before it scrolls instead. */
const MAX_HEIGHT_RATIO = 0.85;

/** Wide enough for a row's label, value and button on one line, as a settings window is. */
const DIALOG_WIDTH = 560;
/** About the Household tab's height, so switching tabs doesn't move the title and tabs under the pointer. */
const DIALOG_MIN_HEIGHT = 620;

interface Props {
  visible: boolean;
  onClose: () => void;
  /** A sign-in code from a scanned QR, handed on to Add a device. */
  pairCode?: string | null;
}

type Tab = 'general' | 'account' | 'household' | 'server';
/** A page pushed inside the phone sheet; `root` is the summary list it opens on. */
type Page = 'root' | 'account' | 'people' | 'devices' | 'add' | 'assistant' | 'server';

const PAGE_TITLES: Record<Page, string> = {
  root: 'Settings',
  account: 'Account',
  people: 'People',
  devices: 'Devices',
  add: 'Add a device',
  assistant: 'Connect an AI assistant',
  server: 'Server',
};

const TABS: Array<{ id: Tab; label: string; Icon: typeof IconSettings }> = [
  { id: 'general', label: 'General', Icon: IconSettings },
  { id: 'account', label: 'Account', Icon: IconPerson },
  { id: 'household', label: 'Household', Icon: IconPeople },
  { id: 'server', label: 'Server', Icon: IconServer },
];

/**
 * Settings, in four groups: General (how this device looks), Account (who is
 * signed in, and signing out), Household (people and their devices) and Server
 * (what this device is connected to).
 *
 * A phone opens on a short summary list, and each row pushes a page inside the
 * same sheet with the way back in its title row. The Mac and the web get a
 * settings window instead, with the groups as tabs across its top, the way a
 * desktop app's settings are laid out.
 *
 * Sample and local mode have no server, account or household, so they get the
 * General group alone and the way out.
 */
export default function ServerSheet({ visible, onClose, pairCode }: Props) {
  const desktop = useDesktopPresentation();
  const { state, household: who, disconnect } = useTasks();
  const household = useHouseholdAdmin(visible);
  const { height } = useWindowSizeWhile(visible);
  const [tab, setTab] = useState<Tab>('general');
  const [page, setPage] = useState<Page>('root');
  /** Desktop only: the page Household is showing in place of its lists. */
  const [adding, setAdding] = useState<'add' | 'assistant' | null>(null);
  const [addFor, setAddFor] = useState<ApproveFor>('self');

  const server = state.mode === 'server';
  const hasHousehold = server && !!who?.me;
  const sample = state.mode === 'sample';

  // Each open starts from the top, unless it was opened to approve a scanned code.
  useEffect(() => {
    if (!visible) return;
    if (pairCode && hasHousehold) {
      setAddFor('self');
      setTab('household');
      setAdding('add');
      setPage('add');
    } else {
      setTab('general');
      setAdding(null);
      setPage('root');
    }
  }, [visible, pairCode, hasHousehold]);

  const startAdding = (as: ApproveFor) => {
    setAddFor(as);
    setAdding('add');
    setPage('add');
  };

  const startAssistant = () => {
    setAdding('assistant');
    setPage('assistant');
  };

  const leave = () => {
    disconnect();
    onClose();
  };

  if (!server) {
    return (
      <Sheet
        visible={visible}
        onClose={onClose}
        title={sample ? 'Sample data' : 'Settings'}
        scroll
        maxHeight={Math.round(height * MAX_HEIGHT_RATIO)}
      >
        <View style={{ gap: PAGE_GAP }}>
          {sample && (
            <Note>
              You're exploring with sample data. Leaving it takes you back to the connect screen, where you can point
              Yarukoto at your own server.
            </Note>
          )}
          <UpdateAvailableGroup />
          <AppearanceGroup label="Appearance" />
          <MacAppGroup />
          <WindowsAppGroup />
          <UpdatesGroup />
          {!MAC && <HelpGroup />}
          <Group>
            <Row title={sample ? 'Leave sample data' : 'Disconnect'} tone="danger" onPress={leave} />
          </Group>
          <VersionFooter />
        </View>
      </Sheet>
    );
  }

  const addPane = <AddDevicePane household={household} initialFor={addFor} initialCode={pairCode} />;

  if (desktop) {
    // Account and Household need a server with households to say anything.
    const tabs = TABS.filter((t) => (t.id !== 'household' && t.id !== 'account') || hasHousehold);
    return (
      <Sheet
        visible={visible}
        onClose={onClose}
        title={adding && tab === 'household' ? PAGE_TITLES[adding] : (tabs.find((t) => t.id === tab)?.label ?? 'Settings')}
        onBack={adding && tab === 'household' ? () => setAdding(null) : undefined}
        dialogWidth={DIALOG_WIDTH}
        dialogMinHeight={DIALOG_MIN_HEIGHT}
        toolbar={
          <TabStrip
            tabs={tabs}
            current={tab}
            onPick={(id) => {
              setTab(id);
              setAdding(null);
            }}
          />
        }
      >
        <View style={{ gap: PAGE_GAP }}>
          {tab === 'general' && (
            <>
              <UpdateAvailableGroup />
              <AppearanceGroup />
              <MacAppGroup />
              <WindowsAppGroup />
              <UpdatesGroup />
              {/* The Mac's Help menu already carries these. */}
              {!MAC && <HelpGroup />}
              <VersionFooter />
            </>
          )}
          {tab === 'account' && <AccountPane household={household} onLeft={onClose} />}
          {tab === 'household' &&
            (adding === 'add' ? (
              addPane
            ) : adding === 'assistant' ? (
              <AssistantPane household={household} />
            ) : (
              <>
                <PeoplePane household={household} desktop onAdd={startAdding} />
                <DevicesPane household={household} desktop onAdd={startAdding} onConnectAssistant={startAssistant} />
              </>
            ))}
          {tab === 'server' && <ServerPane onLeft={onClose} />}
        </View>
      </Sheet>
    );
  }

  const back = page === 'root' ? undefined : () => setPage('root');

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={PAGE_TITLES[page]}
      onBack={back}
      scroll
      keyboard
      maxHeight={Math.round(height * MAX_HEIGHT_RATIO)}
    >
      {page === 'root' && <PhoneRoot household={household} hasHousehold={hasHousehold} onOpen={setPage} onAdd={startAdding} onLeft={onClose} />}
      {page === 'account' && <AccountPane household={household} onLeft={onClose} />}
      {page === 'people' && <PeoplePane household={household} desktop={false} onAdd={startAdding} />}
      {page === 'devices' && <DevicesPane household={household} desktop={false} onAdd={startAdding} onConnectAssistant={startAssistant} />}
      {page === 'add' && addPane}
      {page === 'assistant' && <AssistantPane household={household} />}
      {page === 'server' && <ServerPane onLeft={onClose} />}
    </Sheet>
  );
}

/** The phone's summary list: everything at a glance, with the ways off this server at the foot. */
function PhoneRoot({
  household,
  hasHousehold,
  onOpen,
  onAdd,
  onLeft,
}: {
  household: ReturnType<typeof useHouseholdAdmin>;
  hasHousehold: boolean;
  onOpen: (page: Page) => void;
  onAdd: (as: ApproveFor) => void;
  onLeft: () => void;
}) {
  const styles = useStyles();
  const accent = useAccent();
  const { state, serverName } = useTasks();
  const syncStatus = useSyncStatus();
  const { me } = household;

  return (
    <View style={{ gap: PAGE_GAP }}>
      {me && (
        <Group>
          <Row
            chevron
            onPress={() => onOpen('account')}
            accessibilityLabel="Account"
            leading={
              <View style={[styles.avatar, { backgroundColor: `${accent}22` }]}>
                <Text style={[styles.avatarText, { color: accent }]}>{me.name.slice(0, 1).toUpperCase()}</Text>
              </View>
            }
            title={me.name}
            subtitle={me.role === 'admin' ? 'Admin' : 'Member'}
          />
        </Group>
      )}

      <UpdateAvailableGroup />

      <AppearanceGroup label="General" />

      {hasHousehold && (
        <Group label="Household">
          <Row title="People" value={String(household.live.length)} chevron onPress={() => onOpen('people')} />
          <Row
            divided
            title="Devices"
            value={household.devices ? String(household.devices.length) : null}
            chevron
            onPress={() => onOpen('devices')}
          />
          <Row divided title="Add a device…" tone="action" onPress={() => onAdd('self')} />
        </Group>
      )}

      <Group label="Server">
        <Row value={lastSyncedLabel(new Date(), syncStatus.lastSyncedAt)} chevron onPress={() => onOpen('server')} accessibilityLabel="Server">
          <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <SyncIndicator mode={state.mode} serverUrl={state.serverUrl} serverName={serverName} />
          </View>
        </Row>
      </Group>

      <HelpGroup />

      <LeaveGroup onLeft={onLeft} />

      <VersionFooter />
    </View>
  );
}

/** The row of icon tabs across the top of a desktop settings window. */
function TabStrip({ tabs, current, onPick }: { tabs: typeof TABS; current: Tab; onPick: (tab: Tab) => void }) {
  const styles = useStyles();
  const colors = useColors();
  const accent = useAccent();
  const hoverBg = useHoverBg();
  return (
    <View style={styles.tabs} accessibilityRole="tablist">
      {tabs.map(({ id, label, Icon }) => {
        const on = id === current;
        const color = on ? accent : colors.textSecondary;
        return (
          <Pressable
            key={id}
            onPress={() => onPick(id)}
            style={hoverBg([styles.tab, on && { backgroundColor: `${accent}1F` }], on)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={label}
          >
            <Icon size={20} color={color} />
            <Text style={[styles.tabText, { color }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 15,
  },
  tabs: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 4,
    paddingHorizontal: 12,
    paddingBottom: 10,
    marginBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
  },
  tab: {
    minWidth: 76,
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 5,
    borderRadius: 8,
  },
  tabText: {
    fontFamily: fonts.sansMedium,
    fontSize: 12,
  },
}));
