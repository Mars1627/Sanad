import { implausibleFields, PLAUSIBLE_RANGES, VITAL_LIMITS, VITAL_SIGN_FIELDS, type VitalSign, VitalSigns } from '@rapidmed/contracts';
import { type FormEvent, useState } from 'react';
import { VITAL_LABELS } from '../lib/format.js';
import { Confirm } from './Confirm.js';

type Draft = Record<VitalSign, string>;
const empty: Draft = { heart_rate: '', systolic_bp: '', diastolic_bp: '', resp_rate: '', spo2: '' };

/**
 * Records one set of vital signs. Impossible values are refused (hard limits);
 * unusual values need a second look before saving (QAS-7).
 */
export function VitalsForm(props: { initial?: VitalSigns; title: string; onSave: (values: VitalSigns) => Promise<void>; onCancel?: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => {
    const start = { ...empty };
    for (const field of VITAL_SIGN_FIELDS) if (props.initial?.[field] !== undefined) start[field] = String(props.initial[field]);
    return start;
  });
  const [errors, setErrors] = useState<string[]>([]);
  const [unusual, setUnusual] = useState<{ values: VitalSigns; fields: VitalSign[] } | null>(null);
  const [saving, setSaving] = useState(false);

  function read(): Record<string, number> {
    const values: Record<string, number> = {};
    for (const field of VITAL_SIGN_FIELDS) {
      const text = draft[field].trim();
      if (text !== '') values[field] = Number(text);
    }
    return values;
  }

  async function save(values: VitalSigns) {
    setSaving(true);
    try {
      await props.onSave(values);
      setDraft(empty);
      setErrors([]);
    } catch (error) {
      setErrors([error instanceof Error ? `Not saved: ${error.message}` : 'Not saved. Try again.']);
    } finally {
      setSaving(false);
      setUnusual(null);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = VitalSigns.safeParse(read());
    if (!parsed.success) {
      setErrors(parsed.error.issues.map(issueText));
      return;
    }
    setErrors([]);
    const fields = implausibleFields(parsed.data);
    if (fields.length > 0) setUnusual({ values: parsed.data, fields });
    else await save(parsed.data);
  }

  return (
    <form className="card" onSubmit={submit} noValidate>
      <h2>{props.title}</h2>
      <div className="vitals-grid">
        {VITAL_SIGN_FIELDS.map((field) => (
          <label key={field}>
            {VITAL_LABELS[field].label}
            <span className="with-unit">
              <input
                inputMode="numeric"
                pattern="[0-9]*"
                value={draft[field]}
                onChange={(e) => setDraft({ ...draft, [field]: e.target.value.replace(/[^0-9]/g, '') })}
                aria-label={`${VITAL_LABELS[field].label} in ${VITAL_LABELS[field].unit}`}
              />
              <span className="unit">{VITAL_LABELS[field].unit}</span>
            </span>
          </label>
        ))}
      </div>
      {errors.map((error) => (
        <p key={error} className="error" role="alert">
          {error}
        </p>
      ))}
      <div className="row">
        <button className="primary big grow" disabled={saving}>
          {saving ? 'Saving…' : 'Save reading'}
        </button>
        {props.onCancel && (
          <button type="button" className="big" onClick={props.onCancel}>
            Cancel
          </button>
        )}
      </div>

      {unusual && (
        <Confirm
          title="Check these values"
          confirmLabel="Save anyway"
          cancelLabel="Fix them"
          onCancel={() => setUnusual(null)}
          onConfirm={() => void save(unusual.values)}
        >
          <ul>
            {unusual.fields.map((field) => (
              <li key={field}>
                {VITAL_LABELS[field].label} {unusual.values[field]} {VITAL_LABELS[field].unit} is unusual (usual {PLAUSIBLE_RANGES[field][0]} to{' '}
                {PLAUSIBLE_RANGES[field][1]}).
              </li>
            ))}
          </ul>
        </Confirm>
      )}
    </form>
  );
}

function issueText(issue: { path: PropertyKey[]; code: string; message: string }): string {
  const field = issue.path[0] as VitalSign | undefined;
  if (field && field in VITAL_LIMITS && issue.code !== 'custom') {
    const [low, high] = VITAL_LIMITS[field];
    return `${VITAL_LABELS[field].label} must be a whole number from ${low} to ${high}.`;
  }
  return `${issue.message}.`;
}
