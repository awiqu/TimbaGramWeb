import { t } from '../strings';
import { Toggle } from './ui';

export function ArticleSettings({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const a = t.article;
  return (
    <>
      <div className="settings-row">
        <div>
          <div>{a.mode}</div>
          <small className="muted-text">{a.hint}</small>
        </div>
        <Toggle label={a.mode} checked={value > 0} onChange={(v) => onChange(v ? 300 : 0)} />
      </div>
      {value > 0 && (
        <label className="field">
          <span>{a.limit}</span>
          <input
            type="number"
            min={1}
            max={4096}
            defaultValue={value}
            onChange={(e) => {
              if (e.target.value) onChange(Math.max(1, Math.min(4096, Math.round(Number(e.target.value)))));
            }}
            onBlur={(e) => (e.target.value = String(value))}
          />
        </label>
      )}
    </>
  );
}
