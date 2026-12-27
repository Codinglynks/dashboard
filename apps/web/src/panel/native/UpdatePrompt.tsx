/**
 * Nouvelle version de l'application Android : proposée à l'ouverture, dans la PopUp d'EDP (bottom sheet sur mobile).
 * « Plus tard » la repousse au lendemain. La suite (téléchargement, autorisation, échec) se lit sur l'écran natif de mise
 * à jour.
 */
import { useEffect, useState } from 'react';
import { Button } from '../../edp/components';
import { useTour } from '../onboarding/TourContext';
import { PanelModal } from '../ui';
import { PanelUpdate } from './plugins';
import { candidateToPrompt, rememberPrompt } from './update';
import type { UpdateCandidate } from './update';
import { useUpdateState } from './useUpdateState';

export function UpdatePrompt() {
  const state = useUpdateState();
  const tour = useTour();
  // Gardée tant que la pop-up est ouverte : l'état repasse par « recherche » pendant une vérification.
  const [candidate, setCandidate] = useState<UpdateCandidate | null>(null);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const next = state && candidateToPrompt(state);
    if (next) setCandidate(next);
  }, [state]);

  if (!candidate || tour.active) return null;

  const update = () => {
    setClosing(true);
    void PanelUpdate.openScreen({ start: true });
  };

  return (
    <PanelModal
      closing={closing}
      onClose={() => {
        rememberPrompt(candidate);
        setCandidate(null);
        setClosing(false);
      }}
    >
      <h2>Mise à jour disponible</h2>
      <p className="panel-muted">
        {candidate.channel === 'nightly' ? 'La nightly' : 'La version'} {candidate.versionName} est
        disponible. Vous avez la {state?.installed}. Panel se ferme pendant l’installation.
      </p>
      <div className="panel-pop-up-buttons">
        <Button onClick={() => setClosing(true)}>Plus tard</Button>
        <Button autoFocus buttonType="submit" onClick={update}>
          Mettre à jour
        </Button>
      </div>
    </PanelModal>
  );
}
