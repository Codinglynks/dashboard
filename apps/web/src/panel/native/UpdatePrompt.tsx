/**
 * Nouvelle version de l'application Android : proposée à l'ouverture, dans la PopUp d'EDP (bottom sheet sur mobile).
 * « Plus tard » la repousse au lendemain. La suite (téléchargement, autorisation, échec) se lit dans Paramètres › Mise
 * à jour.
 */
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { useTour } from '../onboarding/TourContext';
import { PanelModal } from '../ui';
import { PanelUpdate } from './plugins';
import { candidateToPrompt, rememberPrompt, UPDATE_SECTION } from './update';
import type { UpdateCandidate } from './update';
import { useUpdateState } from './useUpdateState';

export function UpdatePrompt() {
  const state = useUpdateState();
  const tour = useTour();
  const { activeAccount } = useEdp();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  // Gardée tant que la pop-up est ouverte : l'état repasse par « recherche » pendant une vérification.
  const [candidate, setCandidate] = useState<UpdateCandidate | null>(null);
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    const next = state && candidateToPrompt(state);
    if (next) setCandidate(next);
  }, [state]);

  const updatePage = `/app/${activeAccount}/settings/${UPDATE_SECTION}`;
  const onUpdatePage = pathname === updatePage;

  // Sa page la montre déjà : inutile de la proposer en la quittant.
  useEffect(() => {
    if (!onUpdatePage || !candidate || closing) return;
    rememberPrompt(candidate);
    setCandidate(null);
  }, [onUpdatePage, candidate, closing]);

  if (!state || !candidate || tour.active || (onUpdatePage && !closing)) return null;

  const update = () => {
    if (state.status === 'ready' && state.canInstall) void PanelUpdate.install();
    else if (state.status === 'available') void PanelUpdate.check();
    setClosing(true);
    navigate(updatePage);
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
        disponible. Vous avez la {state.installed}. Panel se ferme pendant l’installation.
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
