import type { GoogleFeature } from '@panel/shared';
import { api } from '../../api';

/** Autorise une fonctionnalité sur la page de Google, qui ramène ensuite ici. */
export async function connectGoogle(feature: GoogleFeature): Promise<void> {
  const { url } = await api.post<{ url: string }>('/api/google/connect', { feature });
  window.location.assign(url);
}
