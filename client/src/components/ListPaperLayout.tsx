import React, { ReactNode, useEffect, useRef, useState } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { Image, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FINE_POINTER } from '../data/platform';
import { ListDef } from '../data/types';
import { IconChevronDown } from '../icons/Icons';
import { PANE_MAX_WIDTH } from '../navigation/SidebarContext';
import { useAccent, useTheme } from '../theme/ThemeContext';
import { makeStyles } from '../theme/styles';
import { fonts } from '../theme/typography';
import EscapeToClose from './EscapeToClose';
import Pressable from './HoverPressable';
import { ListMarker, PaperChoices, paperForColor } from './ListPaper';
import Popover, { PopoverAnchor } from './Popover';
import { useWindowSelector } from './useWindowSelector';

interface FrameProps {
  list?: ListDef;
  children: ReactNode;
}

/** Keep the same child tree across layout changes so quick-add drafts and scroll survive. */
export function ListPaperFrame({ list, children }: FrameProps) {
  const styles = useStyles();
  const { listPaperLayout } = useTheme();
  const { top } = useSafeAreaInsets();
  const [wide, setWide] = useState(false);
  const cover = list && listPaperLayout === 'cover';
  const paper = cover && paperForColor(list.color);
  return (
    <View
      onLayout={(event) => setWide(event.nativeEvent.layout.width >= 600)}
      style={[styles.frame, { paddingTop: top }, cover && styles.cover, cover && wide && styles.wideCover]}
    >
      {cover && (
        <View
          testID="list-paper-cover"
          pointerEvents="none"
          aria-hidden
          style={[StyleSheet.absoluteFill, { backgroundColor: list.color }]}
        >
          {paper && <Image source={paper.print} style={styles.print} />}
          <View style={styles.spine} />
        </View>
      )}
      <View style={[styles.page, cover && styles.notebook, !list && styles.plain]}>
        {children}
      </View>
      {paper && (
        <View pointerEvents="none" aria-hidden style={[styles.tape, wide && styles.wideTape]}>
          <Image source={paper.sample} style={styles.print} />
        </View>
      )}
    </View>
  );
}

interface HeaderProps {
  list: ListDef;
  count: number;
  menu: ReactNode;
  actions: ReactNode;
  onSelect: (color: string) => void;
}

export function ListPaperHeader({ list, count, menu, actions, onSelect }: HeaderProps) {
  const styles = useStyles();
  const { listPaperLayout } = useTheme();
  const accent = useAccent();
  const paper = paperForColor(list.color);
  const printed = listPaperLayout === 'header';
  const button = useRef<View>(null);
  const [anchor, setAnchor] = useState<PopoverAnchor | null>(null);
  const [size, setSize] = useState<'small' | 'medium' | 'large'>('small');
  const focused = useIsFocused();
  // Tabs stay mounted. An open picker on a hidden tab would keep the keyboard.
  useEffect(() => {
    if (!focused) setAnchor(null);
  }, [focused]);
  const short = useWindowSelector((window) => window.height < 480);
  const inline = printed && !short;
  const close = () => setAnchor(null);
  const toggle = () => {
    if (anchor) return close();
    button.current?.measureInWindow((x, y, width, height) => setAnchor({ x, y, width, height }));
  };
  const picker = anchor && (
    <>
      <View style={styles.pickerHeading}>
        <Text style={styles.label}>Washi paper</Text>
        <Pressable onPress={close} accessibilityRole="button" hitSlop={6} style={styles.done}>
          <Text style={[styles.doneText, { color: accent }]}>Done</Text>
        </Pressable>
      </View>
      <PaperChoices color={list.color} singleRow={inline && size === 'large'} onSelect={onSelect} />
    </>
  );

  return (
    <View
      style={styles.header}
      onLayout={(event) => {
        const { width } = event.nativeEvent.layout;
        setSize(width >= 550 ? 'large' : width >= 425 ? 'medium' : 'small');
      }}
    >
      <View>
        {printed && (
          <View
            testID="list-paper-header"
            pointerEvents="none"
            aria-hidden
            style={[StyleSheet.absoluteFill, { backgroundColor: list.color }]}
          >
            {paper && <Image source={paper.print} style={styles.print} />}
          </View>
        )}
        <View style={[styles.bar, printed && !short && styles.tallBar]}>
          {menu && <View style={printed && styles.control}>{menu}</View>}
          <View style={styles.titleSpace}>
            <View style={[styles.titleRow, printed && styles.labelPaper]}>
              <View style={[styles.stripe, { backgroundColor: list.color }]} />
              <Text style={styles.title} numberOfLines={1}>{list.name}</Text>
              <Text style={styles.count}>{count}</Text>
            </View>
          </View>
          <Pressable
            ref={button}
            onPress={toggle}
            accessibilityRole="button"
            accessibilityLabel={`Washi paper: ${paper?.name ?? 'Custom'}`}
            aria-expanded={!!anchor}
            style={styles.trigger}
          >
            <ListMarker color={list.color} />
            {size !== 'small' && <Text style={styles.triggerText}>{paper?.name ?? 'Custom'}</Text>}
            <IconChevronDown size={12} />
          </Pressable>
          <View style={printed && styles.control}>{actions}</View>
        </View>
      </View>
      {picker && (inline ? (
        <EscapeToClose active onEscape={close} style={styles.inline}>{picker}</EscapeToClose>
      ) : (
        <Popover visible anchor={anchor} onClose={close} width={320}>{picker}</Popover>
      ))}
    </View>
  );
}

const useStyles = makeStyles((c) => ({
  print: { width: '100%', height: '100%' },
  frame: { flex: 1, backgroundColor: c.screenBg },
  cover: { paddingHorizontal: 12, paddingBottom: 22 },
  wideCover: { paddingHorizontal: 26, paddingBottom: 30 },
  spine: { position: 'absolute', top: 0, bottom: 0, left: 4, width: 3, backgroundColor: '#0003', borderLeftWidth: 1, borderColor: '#fff6' },
  page: { flex: 1 },
  plain: { paddingTop: 6 },
  notebook: {
    marginTop: 18,
    backgroundColor: c.screenBg,
    borderRadius: 8,
    overflow: 'hidden',
    boxShadow: `1px 3px 0 ${c.border}, 2px 5px 0 ${c.surfaceMuted}, 2px 8px 12px #0004`,
  },
  tape: {
    position: 'absolute', bottom: 9, width: 96, height: 24, alignSelf: 'center',
    opacity: 0.86, transform: [{ rotate: '-5deg' }],
  },
  wideTape: { bottom: 14, width: 114, height: 30 },
  header: { zIndex: 2, paddingBottom: 8 },
  bar: {
    width: '100%', maxWidth: PANE_MAX_WIDTH, flexDirection: 'row', alignItems: 'center',
    paddingHorizontal: FINE_POINTER ? 12 : 9, paddingVertical: 9, gap: 8,
  },
  tallBar: { minHeight: FINE_POINTER ? 96 : 82 },
  control: {
    width: FINE_POINTER ? 32 : 44,
    height: FINE_POINTER ? 32 : 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.surface,
    borderRadius: 24,
  },
  titleSpace: { flex: 1, alignItems: 'flex-start' },
  titleRow: { maxWidth: '100%', flexDirection: 'row', gap: 7, alignItems: 'center' },
  labelPaper: {
    paddingHorizontal: 11, paddingVertical: 9, borderRadius: 2,
    backgroundColor: c.surfaceMuted, transform: [{ rotate: '-1deg' }], boxShadow: '0 2px 5px #0003',
  },
  stripe: { width: 3, height: 23, borderRadius: 1 },
  title: { flexShrink: 1, fontFamily: fonts.sansSemiBold, fontSize: FINE_POINTER ? 19 : 20, color: c.textPrimary },
  count: { fontFamily: fonts.monoRegular, fontSize: 12, color: c.textSecondary },
  trigger: {
    flexDirection: 'row', alignItems: 'center', minHeight: FINE_POINTER ? 32 : 44, gap: 6,
    paddingHorizontal: 8, borderRadius: 9, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface,
  },
  triggerText: { fontFamily: fonts.sansMedium, fontSize: 13, color: c.textPrimary },
  inline: {
    width: '100%', maxWidth: PANE_MAX_WIDTH, paddingHorizontal: 12, paddingTop: 4, paddingBottom: 10,
    backgroundColor: c.surface, borderBottomWidth: 1, borderBottomColor: c.border,
  },
  pickerHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 6 },
  label: { fontFamily: fonts.monoRegular, fontSize: 11.5, letterSpacing: 1, color: c.textSecondary, textTransform: 'uppercase' },
  done: { minHeight: FINE_POINTER ? 28 : 36, justifyContent: 'center' },
  doneText: { fontFamily: fonts.sansSemiBold, fontSize: 14 },
}));
