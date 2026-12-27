import { type CSSProperties, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef } from "react";

/** How wide it is, as in the style sheet, and how far it stays from the edges of the window. */
const WIDE = 280;
const EDGE = 8;

/**
 * The small window to write a few words at a place: a question, a comment, a text.
 * `x` is its left side. It hangs from `top`, or stands on `bottom` and grows upwards, and stays in view while it grows.
 */
export function QuickBox({ x, top, bottom, label, hint, about = label, text, write, near = [], problem, readOnly, focus, most, enter, leave, actions, children, after, box }: {
  x: number; top?: number; bottom?: number;
  label: string; /** Shown while nothing is written. */ hint: string; /** What the field is for, when `label` does not say it. */ about?: string;
  text: string; write: (text: string) => void;
  /** Lines under the field, such as the words it is about. */ near?: (string | undefined | false)[]; problem?: string;
  readOnly?: boolean; focus?: boolean; /** So many letters fit. */ most?: number;
  /** Enter, or the button that submits. `strong`: with Cmd or Ctrl. */ enter: (strong: boolean) => void;
  /** Escape, or a press beside it. */ leave: () => void;
  actions: ReactNode; /** Between the words and the buttons. */ children?: ReactNode; /** Under the buttons. */ after?: ReactNode;
  box?: RefObject<HTMLFormElement | null>;
}) {
  const own = useRef<HTMLFormElement>(null);
  const form = box ?? own;
  const field = useRef<HTMLTextAreaElement>(null);
  const left = useRef(leave);
  left.current = leave;
  useEffect(() => {
    const away = (event: PointerEvent) => { if (!form.current?.contains(event.target as Node)) left.current(); };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [form]);
  useLayoutEffect(() => {
    field.current!.style.height = "auto";
    field.current!.style.height = `${Math.min(220, field.current!.scrollHeight)}px`;
  }, [text]);
  // After every change, because the lines and buttons in it change its height too.
  useLayoutEffect(() => {
    const el = form.current!;
    el.style.translate = "";
    const now = el.getBoundingClientRect();
    const up = Math.min(0, innerHeight - EDGE - now.bottom);
    const move = Math.max(up, EDGE - now.top);
    if (move) el.style.translate = `0 ${move}px`;
  });
  const place: CSSProperties = { left: Math.max(EDGE, Math.min(innerWidth - WIDE - EDGE, x)), top, bottom };
  return (
    <form ref={form} className="pop" style={place} aria-label={label} onSubmit={(event) => { event.preventDefault(); enter(false); }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") { event.preventDefault(); leave(); }
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.target === field.current) { event.preventDefault(); enter(event.metaKey || event.ctrlKey); }
      }}>
      <textarea ref={field} name="words" rows={1} autoFocus={focus} readOnly={readOnly} value={text} maxLength={most} onChange={(event) => write(event.target.value)} placeholder={hint} aria-label={about} />
      {near.map((line, at) => line && <p key={at} className="near" title={line}>{line}</p>)}
      {problem && <p className="near" role="alert">{problem}</p>}
      {children}
      <div className="acts">{actions}</div>
      {after}
    </form>
  );
}
