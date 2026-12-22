import { useCallback, type ReactNode } from 'react';
import { useCreateNotification } from '../../vendor/edp/components/generic/PopUps/Notification';

type AddNotification = (content: ReactNode, options: Record<string, unknown>) => void;

/** Notification d'EDP (son second argument est obligatoire). */
export function useNotify(): (content: ReactNode) => void {
  const add = (useCreateNotification as () => AddNotification | undefined)();
  return useCallback((content: ReactNode) => add?.(content, {}), [add]);
}
