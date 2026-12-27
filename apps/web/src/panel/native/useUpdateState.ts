import { useEffect, useState } from 'react';
import { PanelUpdate } from './plugins';
import type { UpdateState } from './update';

/** État de la mise à jour, suivi en direct. Application Android seulement. */
export function useUpdateState(): UpdateState | null {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    const listener = PanelUpdate.addListener('state', setState);
    void PanelUpdate.getState().then(setState);
    return () => void listener.then((handle) => handle.remove());
  }, []);
  return state;
}
