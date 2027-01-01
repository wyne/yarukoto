import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import Pressable from '../HoverPressable';
import NativeOwnedTextInput from '../NativeOwnedTextInput';
import { makeStyles } from '../../theme/styles';
import { fonts } from '../../theme/typography';
import { useColors } from '../../theme/ThemeContext';
import { useTasks } from '../../data/TaskContext';
import { ApiError } from '../../data/api';
import { ASSISTANT_APPS, AssistantApp, SetupStep, assistantSetup } from '../../data/assistantSetup';
import { Group, Note, PAGE_GAP, Segmented } from './parts';
import { HouseholdAdmin } from './useHouseholdAdmin';

/** How long a Copy button says Copied. */
const COPIED_MS = 1500;
/** How often to look for the assistant's first request while its steps are on screen. */
const ARRIVAL_CHECK_MS = 3000;

/**
 * Connecting an AI assistant over MCP: name it, then copy what its own setup
 * asks for. Each gets its own token, shown only here, so one can be signed out
 * under Devices without disturbing the rest.
 */
export default function AssistantPane({ household }: { household: HouseholdAdmin }) {
  const styles = useStyles();
  const colors = useColors();
  const { state } = useTasks();
  const { api, reload } = household;
  const [app, setApp] = useState<AssistantApp>('hermes');
  const [name, setName] = useState(ASSISTANT_APPS[0].defaultName);
  const [making, setMaking] = useState(false);
  const [made, setMade] = useState<{ id: string; name: string; token: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const arrived = !!made && !!household.devices?.some((d) => d.id === made.id && d.lastSeenAt);

  useEffect(() => {
    if (!made || arrived) return;
    const timer = setInterval(reload, ARRIVAL_CHECK_MS);
    return () => clearInterval(timer);
  }, [made, arrived, reload]);

  const pick = (next: AssistantApp) => {
    setApp(next);
    setName(ASSISTANT_APPS.find((a) => a.value === next)!.defaultName);
    setError(null);
  };

  const create = async () => {
    setMaking(true);
    setError(null);
    try {
      const { device, token } = await api.createAssistant(name.trim());
      setMade({ id: device.id, name: device.name, token });
      reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create a token.');
    } finally {
      setMaking(false);
    }
  };

  if (made) {
    return (
      <View style={{ gap: PAGE_GAP }}>
        {assistantSetup(app, state.serverUrl, made.token).map((step) => (
          <CopyStep key={step.label} step={step} />
        ))}
        {arrived ? (
          <Note tone="ok">{`"${made.name}" is connected.`}</Note>
        ) : (
          <Note>
            The token is shown only this once. It lets the assistant read and change your tasks, so don't share it. To
            disconnect the assistant, sign it out under Devices.
          </Note>
        )}
      </View>
    );
  }

  const blocked = !name.trim() || making;
  return (
    <View style={{ gap: PAGE_GAP }}>
      <View>
        <Text style={styles.label}>Which assistant?</Text>
        <Segmented options={ASSISTANT_APPS} value={app} onChange={pick} />
      </View>
      <View>
        <Text style={styles.label}>Name, as it will appear under Devices</Text>
        <NativeOwnedTextInput
          sheet
          value={name}
          onChangeText={setName}
          placeholder="Assistant name"
          placeholderTextColor={colors.textFaint}
          style={styles.input}
          accessibilityLabel="Assistant name"
        />
      </View>
      <Pressable
        style={[styles.primaryBtn, blocked && styles.btnDisabled]}
        onPress={create}
        disabled={blocked}
        accessibilityRole="button"
      >
        {making ? <ActivityIndicator color={colors.inverseText} /> : <Text style={styles.btnText}>Create token</Text>}
      </Pressable>
      {error && <Note tone="error">{error}</Note>}
    </View>
  );
}

function CopyStep({ step }: { step: SetupStep }) {
  const styles = useStyles();
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    // A browser that refuses the write resolves false rather than throwing.
    const ok = await Clipboard.setStringAsync(step.value).catch(() => false);
    setFailed(!ok);
    setCopied(ok);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <View>
      <Text style={styles.label}>{step.label}</Text>
      <Group>
        <View style={styles.copyRow}>
          <Text style={styles.code} selectable accessibilityLabel={step.label}>
            {step.value}
          </Text>
          <Pressable
            onPress={copy}
            style={styles.copyBtn}
            accessibilityRole="button"
            accessibilityLabel={copied ? 'Copied' : `Copy: ${step.label}`}
            accessibilityLiveRegion="polite"
          >
            <Text style={styles.copyText}>{copied ? 'Copied' : 'Copy'}</Text>
          </Pressable>
        </View>
      </Group>
      {failed && <Note tone="error">Couldn't copy. Select the text and copy it instead.</Note>}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  label: {
    marginBottom: 6,
    paddingHorizontal: 4,
    fontFamily: fonts.sansRegular,
    fontSize: 13,
    lineHeight: 17,
    color: c.textTertiary,
  },
  input: {
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontFamily: fonts.sansRegular,
    fontSize: 16,
    color: c.textPrimary,
    backgroundColor: c.surface,
  },
  primaryBtn: {
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    backgroundColor: c.inverseSurface,
  },
  btnDisabled: {
    backgroundColor: c.textFaint,
  },
  btnText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 15,
    color: c.inverseText,
  },
  copyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingLeft: 12,
    paddingRight: 8,
    paddingVertical: 8,
  },
  code: {
    flex: 1,
    minWidth: 0,
    fontFamily: fonts.monoRegular,
    fontSize: 13,
    lineHeight: 18,
    color: c.textSecondary,
  },
  copyBtn: {
    minWidth: 72,
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 7,
    backgroundColor: c.inverseSurface,
  },
  copyText: {
    fontFamily: fonts.sansSemiBold,
    fontSize: 13.5,
    color: c.inverseText,
  },
}));
