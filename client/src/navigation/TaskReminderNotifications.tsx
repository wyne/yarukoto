import React, { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useTasks } from '../data/TaskContext';
import { parseTaskReminderNotificationData } from '../data/taskReminderNotifications';
import { parseHabitReminderNotificationData } from '../data/habitReminderNotifications';
import { navigationRef } from './DateTimePickerContext';
import { tabNavigation } from './destinations';
import { useDetailActions, useDetailPlacement } from './DetailContext';
import { useShowTask } from './showTask';

export default function TaskReminderNotifications() {
  const { state } = useTasks();
  const { openTask } = useDetailActions();
  const showTask = useShowTask();
  // Read when a tap lands, not subscribed to: a change of screen shouldn't re-run the listener.
  const currentPlacement = useDetailPlacement();
  const placement = useRef(currentPlacement);
  placement.current = currentPlacement;
  const handledResponseRef = useRef<string | null>(null);

  const handleResponse = useCallback(
    (response: Notifications.NotificationResponse): boolean => {
      if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return false;
      const responseKey = `${response.notification.request.identifier}:${response.notification.date}`;
      if (handledResponseRef.current === responseKey) return true;

      const content = response.notification.request.content.data;
      // A habit reminder opens Habits, where the check-in is.
      if (parseHabitReminderNotificationData(content)) {
        if (!navigationRef.isReady()) return false;
        handledResponseRef.current = responseKey;
        const [name, params] = tabNavigation('HabitsTab');
        (navigationRef.navigate as (name: string, params?: object) => void)('Main', { screen: name, params });
        Notifications.clearLastNotificationResponse();
        return true;
      }
      const data = parseTaskReminderNotificationData(content);
      if (!data) return false;
      const task = state.tasks.find((candidate) => candidate.id === data.taskId && !candidate.deletedAt);
      if (!task) return false;

      handledResponseRef.current = responseKey;
      // Over a screen that keeps the task pane away, go to the task's list instead.
      if (placement.current === 'none') showTask(task.id);
      else openTask(task.id);
      Notifications.clearLastNotificationResponse();
      return true;
    },
    [openTask, showTask, state.tasks]
  );

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
    const last = Notifications.getLastNotificationResponse();
    if (last) handleResponse(last);
    return () => subscription.remove();
  }, [handleResponse]);

  return null;
}
