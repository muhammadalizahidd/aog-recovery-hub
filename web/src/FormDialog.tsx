import { useState } from 'react';
import { ApiError, settled, useHub } from './api';
import { Dialog, Do, Field } from './ui';

export type Entry = {
  key: string; label: string; type?: 'text' | 'email' | 'password' | 'datetime-local'; hint?: string; options?: [string, string][]; rows?: number;
  optional?: boolean; wide?: boolean; max?: number; disabled?: boolean; auto?: string;
};
type Values = Record<string, string>;

/** A small form in a window, for adding or changing one record. What is wrong is shown in the form itself. */
export function FormDialog({ title, text, label, done, fields, start, check, work, onClose }: {
  title: string; text?: string; label: string; done: string; fields: Entry[]; start: Values; check?: (v: Values) => string | undefined; work: (v: Values) => Promise<unknown>; onClose: () => void;
}) {
  const { refresh, say } = useHub();
  const [v, setV] = useState(start);
  const [bad, setBad] = useState<{ text: string; field?: string }>();
  const save = async () => {
    const gap = fields.find((f) => !f.optional && !v[f.key]?.trim());
    if (gap) return setBad({ text: `Fill in: ${gap.label.toLowerCase()}.`, field: gap.key });
    const wrong = check?.(v);
    if (wrong) return setBad({ text: wrong });
    try {
      await work(v);
    } catch (e) {
      return setBad({ text: (e as Error).message, field: (e as ApiError).field });
    }
    await refresh();
    await settled();
    say(done);
    onClose();
  };
  return (
    <Dialog title={title} onClose={onClose}>
      {text && <p>{text}</p>}
      <form className="grid" noValidate onSubmit={(e) => { e.preventDefault(); e.currentTarget.querySelector<HTMLButtonElement>('.save')!.click(); }}>
        {fields.map((f, n) => {
          const props = { name: f.key, value: v[f.key] ?? '', disabled: f.disabled, onChange: (e: { target: { value: string } }) => setV({ ...v, [f.key]: e.target.value }) };
          return (
            <Field key={f.key} label={f.label} hint={f.hint} flag={bad?.field === f.key} className={f.wide || f.rows ? 'wide' : ''}>
              {f.options ? <select {...props}>{f.options.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select>
                : f.rows ? <textarea rows={f.rows} maxLength={f.max ?? 8000} {...props} />
                  : <input type={f.type ?? 'text'} maxLength={f.max ?? 200} autoFocus={n === 0} autoComplete={f.auto ?? 'off'} {...props} />}
            </Field>
          );
        })}
        {bad && <p className="notice wide" role="alert">{bad.text}</p>}
        <div className="row wide"><Do kind="solid save" work={save}>{label}</Do><button type="button" onClick={onClose}>Cancel</button></div>
      </form>
    </Dialog>
  );
}

/** Asks before something is removed. */
export function Confirm({ title, text, label, done, work, onClose }: { title: string; text: string; label: string; done: string; work: () => Promise<unknown>; onClose: () => void }) {
  const { run } = useHub();
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      <div className="row"><Do kind="danger" work={async () => { await run(work, done); onClose(); }}>{label}</Do><button type="button" onClick={onClose}>Keep it</button></div>
    </Dialog>
  );
}
