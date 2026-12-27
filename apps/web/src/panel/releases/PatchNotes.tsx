/** Patch notes d'une release : même fenêtre et mêmes blocs que PatchNotes.jsx d'EDP. */
import type { ReleaseDto } from '@panel/shared';
import { InfoPopUp } from '../../edp/components';
import { useEdp } from '../../edp/EdpProvider';
import { fmtDate } from '../../format';
import { parseNotes } from './notes';
import './PatchNotes.css';

/** Notes en Markdown, avec les blocs des patch notes d'EDP. */
export function ReleaseNotes({ notes }: { notes: string }) {
  return parseNotes(notes).map((block, index) => {
    if (block.type === 'heading') {
      return (
        <h3 className="sub-header" key={index}>
          {block.text}
        </h3>
      );
    }
    if (block.type === 'paragraph') return <p key={index}>{block.text}</p>;
    return (
      <ul key={index}>
        {block.items.map((item, i) => (
          <li key={i}>{item}</li>
        ))}
      </ul>
    );
  });
}

export function PatchNotes({ release, onClose }: { release: ReleaseDto; onClose: () => void }) {
  const { timezone } = useEdp();
  return (
    <div id="patch-notes">
      <InfoPopUp
        type="info"
        header={`Nouvelle version de Panel ! v${release.version}`}
        subHeader={fmtDate(release.publishedAt, timezone)}
        contentTitle="Patch notes :"
        onClose={onClose}
      >
        <div>
          <hr />
          {release.title && <p className="first-paragraph">{release.title}</p>}
          <ReleaseNotes notes={release.notes} />
          {release.commits.length > 0 && (
            <>
              <h3 className="sub-header">Commits</h3>
              <ul>
                {release.commits.map((commit) => (
                  <li key={commit.sha}>{commit.title}</li>
                ))}
              </ul>
            </>
          )}
        </div>
      </InfoPopUp>
    </div>
  );
}
