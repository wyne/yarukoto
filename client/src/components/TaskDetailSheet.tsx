import React, { useEffect, useRef } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { BottomSheetFooter, BottomSheetFooterProps } from '@gorhom/bottom-sheet';
import { useDetail } from '../navigation/DetailContext';
import { useColors } from '../theme/ThemeContext';
import FloatingKeyboardDismiss from './FloatingKeyboardDismiss';
import NativeSheet from './NativeSheet';
import TaskDetailView from './TaskDetailView';

function KeyboardDismissFooter({ animatedFooterPosition }: BottomSheetFooterProps) {
  return (
    <BottomSheetFooter animatedFooterPosition={animatedFooterPosition} bottomInset={0} style={styles.keyboardFooter}>
      <FloatingKeyboardDismiss />
    </BottomSheetFooter>
  );
}

/** Narrow-layout presentation: the task detail as a pull-up sheet over the list. */
export default function TaskDetailSheet() {
  const colors = useColors();
  const { openTaskId, closeTask } = useDetail();
  // Held so the sheet still has content to render while it slides back out.
  const lastTaskId = useRef(openTaskId);
  useEffect(() => {
    if (openTaskId) lastTaskId.current = openTaskId;
  }, [openTaskId]);

  /**
   * A task already open as this mounts was beside the list until the window
   * narrowed, such as a phone folding. It hasn't just been opened, so it takes its
   * place without sliding up; the next one slides as usual.
   */
  const carriedOver = useRef(!!openTaskId);
  useEffect(() => {
    if (!openTaskId) carriedOver.current = false;
  }, [openTaskId]);

  const taskId = openTaskId ?? lastTaskId.current;

  return (
    <NativeSheet
      visible={!!openTaskId}
      onClose={closeTask}
      keyboard
      animateOpen={!carriedOver.current}
      // Leaves the top of the list peeking through, so the sheet reads as a layer.
      snapPoints={['92%']}
      background={colors.screenBg}
      footerComponent={Platform.OS === 'ios' ? KeyboardDismissFooter : undefined}
      // TaskDetailView owns its horizontal layout and its own scroll tail
      // clearance; the sheet body must not pad again.
      contentStyle={styles.body}
    >
      {taskId ? (
        <TaskDetailView
          key={taskId}
          taskId={taskId}
          onClose={closeTask}
          variant="sheet"
          active={openTaskId === taskId}
        />
      ) : null}
    </NativeSheet>
  );
}

const styles = StyleSheet.create({
  body: {
    flex: 1,
    paddingHorizontal: 0,
    paddingTop: 0,
    paddingBottom: 0,
  },
  keyboardFooter: {
    backgroundColor: 'transparent',
  },
});
