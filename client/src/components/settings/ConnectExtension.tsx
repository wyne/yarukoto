import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Pressable from '../HoverPressable';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { useColors } from '../../theme/ThemeContext';
import { ApiError } from '../../data/api';
import { Group, Note, Row } from './parts';
import { HouseholdAdmin } from './useHouseholdAdmin';
import { useInvite } from './useInvite';

/** How long the Copy button says Copied before it reads Copy code again. */
const COPIED_MS = 1500;

/**
 * Connecting the browser extension: a code to copy here and paste there. The
 * code is a whole sign-in, server address included, so there is nothing else to
 * fill in. The extension then appears under Devices, where it can be signed out.
 */
export default function ConnectExtension({ household }: { household: HouseholdAdmin }) {
  const styles = useStyles();
  const colors = useColors();
  const [making, setMaking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const { invite, create } = useInvite({
    household,
    onArrived: () => setMessage({ ok: true, text: 'The browser extension is connected.' }),
    onExpired: () => setMessage({ ok: false, text: 'That code expired before it was used.' }),
  });

  const start = async () => {
    setMaking(true);
    setMessage(null);
    try {
      await create('Browser extension', { as: 'self' });
    } catch (err) {
      setMessage({ ok: false, text: err instanceof ApiError ? err.message : 'Could not make a code.' });
    } finally {
      setMaking(false);
    }
  };

  const copy = async () => {
    if (!invite) return;
    // A browser that refuses the write resolves false rather than throwing.
    const ok = await Clipboard.setStringAsync(invite.link).catch(() => false);
    setMessage(ok ? null : { ok: false, text: "Couldn't copy. Select the code and copy it instead." });
    setCopied(ok);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <View style={{ gap: 8 }}>
      <Group
        note={
          invite
            ? "Paste this into the extension's page in your browser. It signs in as you and works once, for ten minutes, so don't share it."
            : 'Adds the page you are on to your Inbox, from the browser toolbar.'
        }
      >
        {invite ? (
          <View style={styles.codeRow}>
            <Text style={styles.code} numberOfLines={1} selectable accessibilityLabel="Connection code">
              {invite.link}
            </Text>
            <Pressable
              onPress={copy}
              style={styles.copyBtn}
              accessibilityRole="button"
              accessibilityLiveRegion="polite"
            >
              <Text style={[styles.copyText, { color: colors.inverseText }]}>{copied ? 'Copied' : 'Copy code'}</Text>
            </Pressable>
          </View>
        ) : making ? (
          <View style={styles.codeRow}>
            <ActivityIndicator size="small" />
          </View>
        ) : (
          <Row title="Connect browser extension" tone="action" onPress={start} />
        )}
      </Group>
      {message && <Note tone={message.ok ? 'ok' : 'error'}>{message.text}</Note>}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingLeft: 12,
    paddingRight: 8,
  },
  code: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.monoRegular,
    fontSize: 13,
    color: c.textSecondary,
  },
  copyBtn: {
    minWidth: 92,
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: c.inverseSurface,
  },
  copyText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13.5,
  },
}));
