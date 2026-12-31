import { requireNativeView, requireOptionalNativeModule } from 'expo';
import { Platform, type NativeSyntheticEvent, type ViewProps } from 'react-native';
import { MAC } from '../../src/data/platform';
import type { TaskDrag } from '../../src/components/taskDropPosition';
import type { TaskAction, TaskMenuCommand } from '../../src/components/taskMenuActions';

interface ListProps extends ViewProps {
  onTaskDrag: (event: NativeSyntheticEvent<TaskDrag>) => void;
  onTaskAction: (event: NativeSyntheticEvent<{ source: string; action: TaskMenuCommand }>) => void;
}

interface CellProps extends ViewProps {
  rowKey: string;
  actions: TaskAction[];
  draggable: boolean;
  completedSection: boolean;
}

// Old development clients can still reorder with the gesture-handler pan.
export const nativeTaskList = Platform.OS === 'ios' && !MAC && requireOptionalNativeModule('TaskList')
  ? {
      List: requireNativeView<ListProps>('TaskList', 'TaskDropView'),
      Cell: requireNativeView<CellProps>('TaskList', 'TaskCellView'),
    }
  : null;
