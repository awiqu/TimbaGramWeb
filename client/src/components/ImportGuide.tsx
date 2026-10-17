import { parseVcard } from '@timba/shared';
import { FileUp } from 'lucide-react';
import { useRef } from 'react';
import { toast } from '../store';
import { t } from '../strings';
import { Modal } from './ui';
import iosFields from '../assets/import/ios-fields.webp';
import iosLists from '../assets/import/ios-lists.webp';
import iosTab from '../assets/import/ios-tab.webp';
import iosTop from '../assets/import/ios-top.webp';

/**
 * «Импорт контактов»: how to take the contacts out of an iPhone into a file, shown on the phone's own screens
 * with the buttons to press ringed in red, and then the file is chosen here. A browser on an iPhone cannot read the
 * address book, so the file is the way; it is read on the device and only the numbers go to the server.
 */

/** a ring round a button of a screenshot; x, y, w, h in the pixels of the picture the ring is drawn on */
interface Ring {
  x: number;
  y: number;
  w: number;
  h: number;
  /** the number of the action, when a picture has several */
  n?: number;
  round?: boolean;
}

function Shot({ src, w, h, rings, flat }: { src: string; w: number; h: number; rings: Ring[]; flat?: boolean }) {
  return (
    <div className={`guide-shot${flat ? ' flat' : ''}`} style={{ aspectRatio: `${w} / ${h}` }}>
      <img src={src} alt="" width={w} height={h} decoding="async" draggable={false} />
      {rings.map((r, i) => (
        <i
          key={i}
          className="guide-ring"
          style={{
            left: `${(r.x / w) * 100}%`,
            top: `${(r.y / h) * 100}%`,
            width: `${(r.w / w) * 100}%`,
            height: `${(r.h / h) * 100}%`,
            borderRadius: r.round ? '50%' : undefined,
          }}
        >
          {r.n && <b>{r.n}</b>}
        </i>
      ))}
    </div>
  );
}

function Step({ n, text, children }: { n: number; text: string; children?: React.ReactNode }) {
  return (
    <section className="guide-step">
      <div className="guide-step-head">
        <span className="guide-step-n">{n}</span>
        <p>{text}</p>
      </div>
      {children}
    </section>
  );
}

// The rings are given in the pixels of the original screenshots, which were cut and shrunk for the page: the pictures
// keep their proportions, so a ring keeps its place at any width.
const TAB = { w: 1206, h: 285 };
const LISTS = { w: 1206, h: 1528 };
const TOP = { w: 1206, h: 245 };
const FIELDS = { w: 1206, h: 1392 };

export function ImportGuideModal({ onClose, onPeople }: { onClose: () => void; onPeople: (people: string[][]) => void }) {
  const input = useRef<HTMLInputElement>(null);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      if (file.size > 30 * 1024 * 1024) throw new Error('too big');
      const people = parseVcard(await file.text());
      if (!people.length) return void toast(t.contacts.guideNoNumbers, 'error');
      onPeople(people);
    } catch {
      toast(t.contacts.guideBadFile, 'error');
    }
  };

  return (
    <Modal
      title={t.contacts.guideTitle}
      onClose={onClose}
      className="import-guide"
      footer={
        <>
          <button className="btn primary block" onClick={() => input.current?.click()}>
            <FileUp size={18} /> {t.contacts.guidePick}
          </button>
          {/* a vCard file; some systems name it by its type, some by the ending */}
          <input
            ref={input}
            type="file"
            hidden
            accept=".vcf,.vcard,text/vcard,text/x-vcard,text/directory,text/plain"
            onChange={(e) => {
              void onFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </>
      }
    >
      <div className="guide">
        <p className="guide-intro">{t.contacts.guideIntro}</p>

        <Step n={1} text={t.contacts.guideStep1}>
          <Shot src={iosTab} {...TAB} flat rings={[{ x: 337, y: 38, w: 321, h: 180 }]} />
        </Step>

        <Step n={2} text={t.contacts.guideStep2}>
          <Shot
            src={iosLists}
            {...LISTS}
            rings={[
              { x: 38, y: 282, w: 1130, h: 175, n: 1 },
              { x: 250, y: 712, w: 715, h: 125, n: 2 },
            ]}
          />
        </Step>

        <Step n={3} text={t.contacts.guideStep3}>
          <Shot
            src={iosFields}
            {...FIELDS}
            rings={[
              { x: 200, y: 1150, w: 806, h: 165, n: 1 },
              { x: 40, y: 65, w: 1126, h: 966, n: 2 },
            ]}
          />
        </Step>

        <Step n={4} text={t.contacts.guideStep4}>
          <Shot src={iosTop} {...TOP} flat rings={[{ x: 1013, y: 37, w: 156, h: 156, round: true }]} />
        </Step>

        <Step n={5} text={t.contacts.guideStep5} />
        <Step n={6} text={t.contacts.guideStep6} />

        <p className="guide-other">{t.contacts.guideOther}</p>
        <p className="guide-other">{t.contacts.importPrivacy}</p>
      </div>
    </Modal>
  );
}
