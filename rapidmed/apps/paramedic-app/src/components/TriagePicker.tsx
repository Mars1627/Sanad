import type { TriageLevel } from '@rapidmed/contracts';
import { TRIAGE } from '../lib/format.js';

/** Triage level 1 (most urgent) to 5. Each change is a new entry. */
export function TriagePicker({ level, onPick }: { level: TriageLevel | null; onPick: (level: TriageLevel) => void }) {
  return (
    <section className="card">
      <h2>Triage</h2>
      <div className="triage">
        {TRIAGE.map((t) => (
          <button
            key={t.level}
            className={level === t.level ? 'picked' : ''}
            style={{ borderColor: t.colour, ...(level === t.level ? { background: t.colour, color: '#fff' } : { color: t.colour }) }}
            onClick={() => level !== t.level && onPick(t.level)}
            aria-pressed={level === t.level}
          >
            <strong>{t.level}</strong>
            <span>{t.name}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
