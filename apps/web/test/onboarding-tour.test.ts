// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  TOUR_STEPS,
  currentPage,
  findAnchor,
  pageToShow,
  tourKeyAction,
} from '../src/panel/onboarding/tour-steps';
import type { TourKeyEvent } from '../src/panel/onboarding/tour-steps';

const key = (k: string, over: Partial<TourKeyEvent> = {}): TourKeyEvent => ({
  key: k,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  shiftKey: false,
  typing: false,
  ...over,
});

describe('étapes de la visite', () => {
  it('cinq bulles dans l’ordre : Cahier, Nouvelle tâche, tâche liée, Agenda, raccourcis', () => {
    expect(TOUR_STEPS.map((s) => s.id)).toEqual([
      'homeworks',
      'new-task',
      'linked-task',
      'agenda',
      'shortcuts',
    ]);
  });

  it('la bulle des raccourcis n’a pas d’ancre : elle est centrée', () => {
    expect(TOUR_STEPS.find((s) => s.id === 'shortcuts')?.anchors).toEqual([]);
  });

  it('l’entrée du Cahier se cherche dans la navigation, jamais par #homeworks seul (id en double)', () => {
    const anchors = TOUR_STEPS[0]!.anchors;
    expect(anchors.every((a) => a !== '#homeworks' && a.includes('#homeworks a'))).toBe(true);
  });
});

describe('pages de la visite', () => {
  it('lit la page dans /app/:userId/<page>', () => {
    expect(currentPage('/app/0/homeworks')).toBe('homeworks');
    expect(currentPage('/app/2/agenda')).toBe('agenda');
    expect(currentPage('/app')).toBe('');
  });

  it('ne navigue que si la page de l’étape n’est pas déjà affichée', () => {
    const newTask = TOUR_STEPS.find((s) => s.id === 'new-task')!;
    expect(pageToShow(newTask, '/app/0/dashboard')).toBe('homeworks');
    expect(pageToShow(newTask, '/app/0/homeworks')).toBeNull();
    expect(pageToShow(TOUR_STEPS[0]!, '/app/0/dashboard')).toBeNull();
  });
});

describe('recherche de l’ancre', () => {
  it('prend le premier élément visible : « Nouvelle tâche » existe en deux copies, une masquée', () => {
    document.body.innerHTML = `
      <button id="header-copy" data-tour="new-task" data-hidden="1"></button>
      <button id="inline-copy" data-tour="new-task"></button>`;
    const el = findAnchor(
      ['[data-tour="new-task"]'],
      document,
      (e) => !e.hasAttribute('data-hidden'),
    );
    expect(el?.id).toBe('inline-copy');
  });

  it('essaie les sélecteurs dans l’ordre et renvoie null sans cible', () => {
    document.body.innerHTML = `<div id="b" class="b"></div><div id="c" class="c"></div>`;
    const always = () => true;
    expect(findAnchor(['.absent', '.c', '.b'], document, always)?.id).toBe('c');
    expect(findAnchor(['.absent'], document, always)).toBeNull();
    expect(findAnchor([], document, always)).toBeNull();
  });
});

describe('touches', () => {
  it('Échap quitte, même pendant une saisie', () => {
    expect(tourKeyAction(key('Escape'))).toBe('quit');
    expect(tourKeyAction(key('Escape', { typing: true }))).toBe('quit');
  });

  it('les flèches changent de bulle', () => {
    expect(tourKeyAction(key('ArrowRight'))).toBe('next');
    expect(tourKeyAction(key('ArrowLeft'))).toBe('prev');
  });

  it('les flèches ne sont pas prises pendant une saisie ni avec un modificateur (raccourcis d’EDP)', () => {
    expect(tourKeyAction(key('ArrowRight', { typing: true }))).toBeNull();
    expect(tourKeyAction(key('ArrowRight', { ctrlKey: true, altKey: true }))).toBeNull();
    expect(tourKeyAction(key('ArrowLeft', { shiftKey: true }))).toBeNull();
    expect(tourKeyAction(key('a'))).toBeNull();
  });
});
