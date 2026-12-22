/** Paramètres › Raccourcis clavier : liste d'EDP (gérés par panel/shortcuts.ts). */
import { KeyboardKey } from '../../edp/components';

export function ShortcutsSection() {
  return (
    <>
      <div className="split-heading">
        <hr />
        <h3 className="heading">Navigation</h3>
      </div>
      <div className="shortcuts">
        <div className="shortcut">
          <span>Changer de page</span>
          <div className="keys">
            <KeyboardKey keyName="Control">Ctrl</KeyboardKey>{' '}
            <KeyboardKey keyName="Alt">Alt</KeyboardKey>{' '}
            <KeyboardKey keyName="ArrowLeft">←</KeyboardKey> /{' '}
            <KeyboardKey keyName="ArrowRight">→</KeyboardKey>
          </div>
        </div>
        <div className="shortcut">
          <span>Basculer sur la page #</span>
          <div className="keys">
            <KeyboardKey keyName="Control">Ctrl</KeyboardKey>{' '}
            <KeyboardKey keyName="Alt">Alt</KeyboardKey>{' '}
            <KeyboardKey keyName="NumLock">Num</KeyboardKey>
          </div>
        </div>
        <div className="shortcut">
          <span>Changer de compte</span>
          <div className="keys">
            <KeyboardKey keyName="Control">Ctrl</KeyboardKey>{' '}
            <KeyboardKey keyName="Alt">Alt</KeyboardKey>{' '}
            <KeyboardKey keyName="ArrowUp">↑</KeyboardKey> /{' '}
            <KeyboardKey keyName="ArrowDown">↓</KeyboardKey>
          </div>
        </div>
        <div className="shortcut">
          <span>Cibler le menu de navigation</span>
          <div className="keys">
            <KeyboardKey keyName="Control">Ctrl</KeyboardKey>{' '}
            <KeyboardKey keyName="Alt">Alt</KeyboardKey> <KeyboardKey keyName="m">M</KeyboardKey>
          </div>
        </div>
      </div>

      <div className="split-heading">
        <hr />
        <h3 className="heading">Apparence</h3>
      </div>
      <div className="shortcuts">
        <div className="shortcut">
          <span>Alterner le thème</span>
          <div className="keys">
            <KeyboardKey keyName="Control">Ctrl</KeyboardKey>{' '}
            <KeyboardKey keyName="Alt">Alt</KeyboardKey> <KeyboardKey keyName="t">T</KeyboardKey>
          </div>
        </div>
        <div className="shortcut">
          <span>Alterner le mode d'affichage</span>
          <div className="keys">
            <KeyboardKey keyName="Control">Ctrl</KeyboardKey>{' '}
            <KeyboardKey keyName="Alt">Alt</KeyboardKey> <KeyboardKey keyName="d">D</KeyboardKey>
          </div>
        </div>
      </div>

      <div className="split-heading">
        <hr />
        <h3 className="heading">Personnalisation</h3>
      </div>
      <div className="shortcuts">
        <div className="shortcut">
          <span>Basculer en plein écran</span>
          <div className="keys">
            <KeyboardKey keyName="Control">Ctrl</KeyboardKey>{' '}
            <KeyboardKey keyName="Alt">Alt</KeyboardKey> <KeyboardKey keyName="f">F</KeyboardKey>
          </div>
        </div>
        <div className="shortcut">
          <span>Redimensionner la BottomSheet</span>
          <div className="keys-container">
            <div className="keys">
              <KeyboardKey keyName="PageUp">PageHaut</KeyboardKey> /{' '}
              <KeyboardKey keyName="PageDown">PageBas</KeyboardKey>
            </div>
            <div className="keys">
              <KeyboardKey keyName="ArrowUp">↑</KeyboardKey> /{' '}
              <KeyboardKey keyName="ArrowDown">↓</KeyboardKey>
            </div>
            <div className="keys">
              <KeyboardKey keyName="Home">Début</KeyboardKey> /{' '}
              <KeyboardKey keyName="End">Fin</KeyboardKey>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
