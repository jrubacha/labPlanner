import { useEffect, useRef, useState } from 'preact/hooks';
import type { DialogSpec } from '../../store/dialogs';
import { dialogStack, toasts } from '../../store/dialogs';

function Dialog({ spec, top }: { spec: DialogSpec; top: boolean }) {
  const [text, setText] = useState(spec.input?.value ?? '');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('textarea, input, .btn.primary, .btn.danger');
    el?.focus();
  }, []);
  const cancelValue = spec.buttons.find((b) => b.value === false || b.value === 'cancel')?.value ?? null;
  return (
    <div
      class="modal-backdrop"
      style={{ zIndex: top ? 1001 : 1000 }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation();
          spec.resolve({ value: cancelValue, text });
        }
      }}
    >
      <div class={`modal ${spec.wide ? 'wide' : ''}`} ref={ref} role="dialog" aria-modal="true" aria-label={spec.title}>
        <h2>{spec.title}</h2>
        {spec.body && <div class="modal-body">{spec.body}</div>}
        {spec.input && (
          <label class="field">
            <span>{spec.input.label}</span>
            {spec.input.multiline ? (
              <textarea rows={5} value={text} onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
            ) : (
              <input
                type="text"
                value={text}
                onInput={(e) => setText((e.target as HTMLInputElement).value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    const primary = spec.buttons.find((b) => b.kind === 'primary');
                    if (primary) spec.resolve({ value: primary.value, text });
                  }
                }}
              />
            )}
          </label>
        )}
        <div class="modal-buttons">
          {spec.buttons.map((b) => (
            <button key={b.label} class={`btn ${b.kind ?? ''}`} onClick={() => spec.resolve({ value: b.value, text })}>
              {b.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function DialogHost() {
  const stack = dialogStack.value;
  return (
    <>
      {stack.map((d, i) => (
        <Dialog key={i} spec={d} top={i === stack.length - 1} />
      ))}
    </>
  );
}

export function Toasts() {
  return (
    <div class="toasts" aria-live="polite">
      {toasts.value.map((t) => (
        <div key={t.id} class={`toast ${t.kind}`}>
          {t.text}
        </div>
      ))}
    </div>
  );
}
