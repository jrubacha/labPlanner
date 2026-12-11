/**
 * Form inputs that commit on change (blur / Enter), not on every keystroke.
 * They keep local text while editing so invalid intermediate values are OK.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import { centsToInput, money, parseMoney } from '../../model/money';
import type { Cents } from '../../model/types';

interface TextProps {
  value: string;
  onCommit: (v: string) => void;
  placeholder?: string;
  class?: string;
  multiline?: boolean;
  rows?: number;
  type?: string;
  title?: string;
  autoFocus?: boolean;
  disabled?: boolean;
}

export function TextInput({ value, onCommit, multiline, rows, class: cls, type, ...rest }: TextProps) {
  const [text, setText] = useState(value);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(value);
  }, [value]);
  const commit = (v: string) => {
    editing.current = false;
    if (v !== value) onCommit(v);
  };
  const common = {
    value: text,
    class: cls,
    onFocus: () => (editing.current = true),
    onInput: (e: Event) => setText((e.target as HTMLInputElement).value),
    onBlur: (e: Event) => commit((e.target as HTMLInputElement).value),
    ...rest,
  };
  if (multiline) return <textarea {...common} rows={rows ?? 4} />;
  return (
    <input
      type={(type ?? 'text') as 'text'}
      {...common}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setText(value);
          editing.current = false;
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur());
        }
      }}
    />
  );
}

export function MoneyInput({
  value,
  onCommit,
  class: cls,
  disabled,
  title,
}: {
  value: Cents;
  onCommit: (v: Cents) => void;
  class?: string;
  disabled?: boolean;
  title?: string;
}) {
  const [text, setText] = useState(centsToInput(value));
  const [bad, setBad] = useState(false);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(centsToInput(value));
  }, [value]);
  return (
    <span class={`money-input ${cls ?? ''} ${bad ? 'invalid' : ''}`} title={title}>
      <span class="prefix">$</span>
      <input
        type="text"
        inputMode="decimal"
        value={text}
        disabled={disabled}
        onFocus={(e) => {
          editing.current = true;
          (e.target as HTMLInputElement).select();
        }}
        onInput={(e) => {
          const t = (e.target as HTMLInputElement).value;
          setText(t);
          setBad(parseMoney(t) === null);
        }}
        onBlur={(e) => {
          editing.current = false;
          const c = parseMoney((e.target as HTMLInputElement).value);
          if (c === null) {
            setText(centsToInput(value));
            setBad(false);
            return;
          }
          setText(centsToInput(c));
          if (c !== value) onCommit(c);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        }}
      />
    </span>
  );
}

export function NumberInput({
  value,
  onCommit,
  min = 0,
  step = 1,
  class: cls,
  disabled,
}: {
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  step?: number;
  class?: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(String(value));
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setText(String(value));
  }, [value]);
  return (
    <input
      type="number"
      class={`num ${cls ?? ''}`}
      value={text}
      min={min}
      step={step}
      disabled={disabled}
      onFocus={() => (editing.current = true)}
      onInput={(e) => setText((e.target as HTMLInputElement).value)}
      onBlur={(e) => {
        editing.current = false;
        const n = Number((e.target as HTMLInputElement).value);
        if (!Number.isFinite(n) || (e.target as HTMLInputElement).value === '') {
          setText(String(value));
          return;
        }
        const v = Math.max(min, n);
        setText(String(v));
        if (v !== value) onCommit(v);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

export interface Option {
  value: string;
  label: string;
}

export function Select({
  value,
  options,
  onChange,
  empty,
  class: cls,
  disabled,
  title,
}: {
  value: string | null;
  options: Option[];
  onChange: (v: string | null) => void;
  /** Label for an empty/null choice; omit to disallow. */
  empty?: string;
  class?: string;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <select
      class={cls}
      value={value ?? ''}
      disabled={disabled}
      title={title}
      onChange={(e) => {
        const v = (e.target as HTMLSelectElement).value;
        onChange(v === '' ? null : v);
      }}
    >
      {empty !== undefined && <option value="">{empty}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function DateInput({ value, onCommit, class: cls }: { value: string | null; onCommit: (v: string | null) => void; class?: string }) {
  return (
    <input
      type="date"
      class={cls}
      value={value ?? ''}
      onChange={(e) => {
        const v = (e.target as HTMLInputElement).value;
        onCommit(v || null);
      }}
    />
  );
}

export function Money({ value, class: cls }: { value: Cents; class?: string }) {
  return <span class={`money ${cls ?? ''} ${value < 0 ? 'neg' : ''}`}>{money(value)}</span>;
}
