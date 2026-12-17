import {useFocusEffect} from '@react-navigation/native';
import {useCallback, useEffect, useRef} from 'react';
import {reconcileCompletedDownloadOutputs} from '../downloadReconciliation';
import {scheduleWhenIdleWithDeadline} from '../performance/idleWork';

// Scope changes cancel pending native results. Record removal during validation
// must not restart the job; only a new title/season or focus starts another pass.
export const useDownloadedTitleValidation = (
  scope: string,
  recordIds: readonly string[],
): void => {
  const latestIds = useRef(recordIds);
  useEffect(() => {latestIds.current = recordIds;}, [recordIds]);
  // Rows come from the saved download records. File checks only reconcile
  // changes on disk and may outlive the current navigation transition.
  useFocusEffect(
    useCallback(() => {
      const ids = new Set(latestIds.current);
      if (!ids.size) return;
      return scheduleWhenIdleWithDeadline(signal => {
        reconcileCompletedDownloadOutputs(signal, ids).catch(error => {
          if (!signal.aborted) console.warn('Title file validation failed:', error);
        });
      }, 0, 800);
    }, [scope]),
  );
};
