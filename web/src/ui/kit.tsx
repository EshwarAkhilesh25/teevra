import { useEffect, useRef, useState, type AnchorHTMLAttributes, type ButtonHTMLAttributes, type FormEvent, type InputHTMLAttributes, type ReactNode } from "react";
import { Refusal } from "../api";
import { go } from "../router";

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
export function ago(time: string) {
  const seconds = (new Date(time).getTime() - Date.now()) / 1000;
  if (seconds > -45) return "just now";
  for (const [unit, size] of [["day", 86400], ["hour", 3600], ["minute", 60]] as const)
    if (-seconds >= size) return relative.format(Math.round(seconds / size), unit);
  return "a minute ago";
}
export const clock = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function Link({ href, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  return (
    <a
      href={href}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.button) return;
        event.preventDefault();
        go(href);
      }}
      {...props}
    />
  );
}

/** Shakes the phone a little, where phones allow it. */
export const buzz = (...pattern: number[]) => navigator.vibrate?.(pattern);

/** Prices are in paise and always whole rupees. */
export const rupees = (paise: number) => `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;
/** Times are in seconds of the city. */
export const minutes = (seconds: number) => `${Math.max(1, Math.round(seconds / 60))} min`;
export const kilometers = (meters: number) => `${(meters / 1000).toFixed(1)} km`;

/** A button that waits for its action, so it can't be pressed twice. */
export function Button({ onPress, className = "button", ...props }: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick"> & { onPress?: () => unknown }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      {...props}
      disabled={props.disabled || busy}
      onClick={async () => {
        setBusy(true);
        try {
          await onPress?.();
        } catch (problem) {
          say(problem instanceof Error ? problem.message : "Something went wrong");
        } finally {
          setBusy(false);
        }
      }}
    />
  );
}

export type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; name: string; hint?: string };

export function Form({ fields, action, busyText = "One moment", onSubmit, children }: { fields: FieldProps[]; action: string; busyText?: string; onSubmit: (values: Record<string, string>) => Promise<unknown>; children?: ReactNode }) {
  const [problem, setProblem] = useState<Refusal | null>(null);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  // Leads people straight to what they have to correct.
  useEffect(() => { if (problem) form.current?.querySelector<HTMLInputElement>("[aria-invalid=true]")?.focus(); }, [problem]);
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    setBusy(true);
    setProblem(null);
    try {
      await onSubmit(values);
    } catch (error) {
      setProblem(error instanceof Refusal ? error : new Refusal(0, "Something went wrong. Try again."));
    } finally {
      setBusy(false);
    }
  };
  const general = problem && !fields.some(({ name }) => problem.fields[name]) ? problem.message : "";
  return (
    <form ref={form} className="form" onSubmit={submit} noValidate>
      {children}
      {fields.map((field) => <Field key={field.name} {...field} problem={problem?.fields[field.name]} />)}
      <p className="wrong" role="alert">{general}</p>
      <button className="button wide" aria-disabled={busy}>{busy ? <><i className="spinner" aria-hidden="true" />{busyText}</> : action}</button>
    </form>
  );
}

function Field({ label, hint, problem, type, ...input }: FieldProps & { problem?: string }) {
  const [visible, setVisible] = useState(false);
  const id = `field-${input.name}`;
  const secret = type === "password";
  return (
    <div className="labelled">
      <label htmlFor={id}>{label}</label>
      <div className={secret ? "secret" : ""}>
        <input id={id} type={secret && visible ? "text" : type} {...input} aria-invalid={!!problem} aria-describedby={`${id}-note`} />
        {secret && <button type="button" onClick={() => setVisible(!visible)} aria-pressed={visible}>{visible ? "Hide" : "Show"}</button>}
      </div>
      <p id={`${id}-note`} className={problem ? "wrong" : "soft"}>{problem ?? hint}</p>
    </div>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(event) => event.target === ref.current && ref.current?.close()} aria-label={title}>
      <header>
        <h2>{title}</h2>
        <button type="button" className="icon" aria-label="Close" onClick={() => ref.current?.close()}>&times;</button>
      </header>
      {children}
    </dialog>
  );
}

type Note = { text: string; action?: { name: string; run: () => unknown } };
let showNote: (note: Note) => void = () => {};
/** A short message at the bottom of the page, optionally with a way to undo what happened. */
export const say = (text: string, action?: Note["action"]) => showNote({ text, action });

export function Notes() {
  const [note, setNote] = useState<Note | null>(null);
  useEffect(() => {
    showNote = setNote;
  }, []);
  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), note.action ? 9000 : 5000);
    return () => clearTimeout(timer);
  }, [note]);
  return (
    <div className="note" role="status">
      {note && <p key={note.text}>{note.text}{note.action && <button onClick={() => { note.action!.run(); setNote(null); }}>{note.action.name}</button>}</p>}
    </div>
  );
}
