import { signal } from '@preact/signals';
import type { ComponentChildren } from 'preact';

export interface DialogButton<T> {
  label: string;
  value: T;
  kind?: 'primary' | 'danger' | 'default';
}

export interface DialogSpec {
  title: string;
  body?: ComponentChildren;
  buttons: DialogButton<unknown>[];
  /** Optional text field, returned as `text` in the result. */
  input?: { label: string; value: string; multiline?: boolean };
  wide?: boolean;
  resolve: (r: { value: unknown; text: string }) => void;
}

export const dialogStack = signal<DialogSpec[]>([]);

export function openDialog<T>(spec: Omit<DialogSpec, 'resolve' | 'buttons'> & { buttons: DialogButton<T>[] }): Promise<{
  value: T | null;
  text: string;
}> {
  return new Promise((resolve) => {
    const d: DialogSpec = {
      ...spec,
      buttons: spec.buttons as DialogButton<unknown>[],
      resolve: (r) => {
        dialogStack.value = dialogStack.value.filter((x) => x !== d);
        resolve(r as { value: T | null; text: string });
      },
    };
    dialogStack.value = [...dialogStack.value, d];
  });
}

export async function confirmDialog(opts: {
  title: string;
  body?: ComponentChildren;
  confirm?: string;
  danger?: boolean;
}): Promise<boolean> {
  const r = await openDialog<boolean>({
    title: opts.title,
    body: opts.body,
    buttons: [
      { label: 'Cancel', value: false },
      { label: opts.confirm ?? 'OK', value: true, kind: opts.danger ? 'danger' : 'primary' },
    ],
  });
  return r.value === true;
}

export async function promptDialog(opts: {
  title: string;
  label: string;
  value?: string;
  confirm?: string;
  body?: ComponentChildren;
  multiline?: boolean;
}): Promise<string | null> {
  const r = await openDialog<boolean>({
    title: opts.title,
    body: opts.body,
    input: { label: opts.label, value: opts.value ?? '', multiline: opts.multiline },
    buttons: [
      { label: 'Cancel', value: false },
      { label: opts.confirm ?? 'OK', value: true, kind: 'primary' },
    ],
  });
  return r.value ? r.text : null;
}

export async function alertDialog(title: string, body?: ComponentChildren) {
  await openDialog({ title, body, buttons: [{ label: 'OK', value: true, kind: 'primary' }] });
}

/* ---------- Toasts ---------- */

export interface Toast {
  id: number;
  text: string;
  kind: 'info' | 'error' | 'success';
}
export const toasts = signal<Toast[]>([]);
let toastId = 0;
export function toast(text: string, kind: Toast['kind'] = 'info', ms = 4000) {
  const t = { id: ++toastId, text, kind };
  toasts.value = [...toasts.value, t];
  setTimeout(() => (toasts.value = toasts.value.filter((x) => x !== t)), kind === 'error' ? ms * 2 : ms);
}
