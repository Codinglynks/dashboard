/**
 * Versions de Panel : numéro sous le logo (`#version-tag` du header d'EDP) et patch notes, ouvertes d'elles-mêmes à
 * la première visite qui suit une release, ou depuis le menu (`#patch-notes`, comme EDP). Un déploiement sans
 * release est un hotfix : la page se recharge (appRefresh.ts) et rien n'est annoncé. Dans l'application Android, tout
 * suit la version de l'APK (useRelease.ts).
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import type { ReleaseDto } from '@panel/shared';
import { useTour } from '../onboarding/TourContext';
import { PatchNotes } from './PatchNotes';

export const PATCH_NOTES_HASH = '#patch-notes';

/** Numéro de version sous le logo. Le header d'EDP est monté avant ce composant. */
export function VersionTag({ version }: { version: string | null }) {
  const [logo, setLogo] = useState<Element | null>(null);
  useEffect(() => setLogo(document.querySelector('.header-logo-container a')), []);
  if (!logo || !version) return null;
  return createPortal(<div id="version-tag">{version}</div>, logo);
}

export function PatchNotesHost({
  release,
  unread,
  onSeen,
}: {
  release: ReleaseDto | null;
  unread: boolean;
  onSeen: (tag: string) => void;
}) {
  const tour = useTour();
  const { hash, pathname, search } = useLocation();
  const navigate = useNavigate();
  const requested = hash === PATCH_NOTES_HASH;
  // Pas pendant la visite guidée : elle pointe des éléments de la page.
  if (!release || tour.active || !(requested || unread)) return null;
  return (
    <PatchNotes
      key={release.tag}
      release={release}
      onClose={() => {
        if (unread) onSeen(release.tag);
        if (requested) navigate({ pathname, search }, { replace: true });
      }}
    />
  );
}
