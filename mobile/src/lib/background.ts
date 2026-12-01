import * as BackgroundTask from 'expo-background-task';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';

import { hasActivities, refreshActivities } from './live-activity';

// iOS background refresh: iOS wakes the app now and then (it decides when, at the earliest
// every 15 minutes, more often for apps you open a lot) and we bring the Live Activities up to
// date. Real-time updates while the app is closed would need push, which a free Apple ID lacks.

const TASK = 'bibu-refresh';
const usable = Platform.OS === 'ios' && Constants.executionEnvironment !== ExecutionEnvironment.StoreClient;

if (usable) {
  try {
    // Must run at startup, also when iOS launches the app in the background for the task.
    TaskManager.defineTask(TASK, async () => {
      try {
        const did = await refreshActivities();
        // Nothing left to watch: stop asking iOS for wake-ups until the next job.
        if (!did && !(await hasActivities())) await BackgroundTask.unregisterTaskAsync(TASK).catch(() => {});
        return BackgroundTask.BackgroundTaskResult.Success;
      } catch {
        return BackgroundTask.BackgroundTaskResult.Failed;
      }
    });
  } catch {
    // task manager not available
  }
}

/** Asks iOS for background wake-ups while a Live Activity is shown. */
export async function scheduleBackgroundRefresh() {
  if (!usable) return;
  try {
    if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
    if (await TaskManager.isTaskRegisteredAsync(TASK)) return;
    await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: 15 });
  } catch {
    // background refresh switched off
  }
}
