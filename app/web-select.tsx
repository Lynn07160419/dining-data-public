"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type WebSelectOption = { value: string; label: string; group?: string; disabled?: boolean };
type MenuAction = { label: string; onSelect: () => void; disabled?: boolean };
const NO_ACTIONS: MenuAction[] = [];

export default function WebSelect({ label, value, options, onChange, disabled = false, required = false, menu = false, actions = NO_ACTIONS, busyLabel }: {
  label: string;
  value: string;
  options: WebSelectOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  menu?: boolean;
  actions?: MenuAction[];
  busyLabel?: string;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState({ left: 0, top: 0, width: 0, maxHeight: 280, transform: "" });
  const typed = useRef({ text: "", at: 0 });
  const scrollActive = useRef(false);
  const entries = useMemo(() => [...options.map((option) => ({ ...option, action: undefined as (() => void) | undefined })), ...actions.map((action, index) => ({ value: `action-${index}`, label: action.label, disabled: action.disabled, group: undefined, action: action.onSelect }))], [options, actions]);
  const selected = options.find((option) => option.value === value);
  const updatePosition = useCallback(() => {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    const viewport = window.visualViewport;
    const viewportLeft = viewport?.offsetLeft ?? 0, viewportTop = viewport?.offsetTop ?? 0;
    const viewportWidth = viewport?.width ?? window.innerWidth, viewportHeight = viewport?.height ?? window.innerHeight;
    const width = Math.min(Math.max(rect.width, 200), viewportWidth - 24);
    const below = viewportTop + viewportHeight - rect.bottom - 12, above = rect.top - viewportTop - 12;
    const upwards = below < 180 && above > below;
    const maxHeight = Math.min(320, Math.max(80, upwards ? above : below));
    const next = { left: Math.max(viewportLeft + 12, Math.min(rect.left, viewportLeft + viewportWidth - width - 12)), top: upwards ? rect.top - 6 : rect.bottom + 6, width, maxHeight, transform: upwards ? "translateY(-100%)" : "" };
    setPosition((previous) => previous.left === next.left && previous.top === next.top && previous.width === next.width && previous.maxHeight === next.maxHeight && previous.transform === next.transform ? previous : next);
  }, []);
  const close = useCallback((restoreFocus = true) => { setOpen(false); typed.current = { text: "", at: 0 }; if (restoreFocus) trigger.current?.focus({ preventScroll: true }); }, []);
  const show = () => {
    if (disabled) return;
    setPortalTarget(trigger.current?.closest("dialog") ?? document.body);
    updatePosition();
    const selectedIndex = entries.findIndex((entry) => entry.value === value && !entry.disabled);
    scrollActive.current = true;
    setActive(selectedIndex >= 0 ? selectedIndex : Math.max(0, entries.findIndex((entry) => !entry.disabled)));
    setOpen(true);
  };
  const choose = (index: number) => {
    const entry = entries[index];
    if (!entry || entry.disabled) return;
    close();
    if (entry.action) entry.action(); else onChange(entry.value);
  };
  const expanded = open && !disabled;

  useEffect(() => {
    if (!open) return;
    if (disabled) {
      const frame = requestAnimationFrame(() => close(false));
      return () => cancelAnimationFrame(frame);
    }
    let frame = 0;
    const update = (event?: Event) => {
      if (event?.target instanceof Node && popup.current?.contains(event.target)) return;
      if (frame) return;
      frame = requestAnimationFrame(() => { frame = 0; updatePosition(); });
    };
    const outside = (event: PointerEvent) => { const target = event.target as Node; if (!trigger.current?.contains(target) && !popup.current?.contains(target)) close(false); };
    update();
    if (menu) popup.current?.focus({ preventScroll: true });
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("pointerdown", outside, true); window.removeEventListener("resize", update); window.removeEventListener("scroll", update, true); window.visualViewport?.removeEventListener("resize", update); window.visualViewport?.removeEventListener("scroll", update); };
  }, [open, disabled, entries.length, menu, close, updatePosition]);

  useEffect(() => {
    if (!expanded || !scrollActive.current) return;
    scrollActive.current = false;
    const option = document.getElementById(`${id}-option-${active}`), list = popup.current;
    if (!option || !list) return;
    // Scroll only the menu, never the page underneath it.
    const optionBounds = option.getBoundingClientRect(), listBounds = list.getBoundingClientRect();
    if (optionBounds.top < listBounds.top + 6) list.scrollTop -= listBounds.top + 6 - optionBounds.top;
    else if (optionBounds.bottom > listBounds.bottom - 6) list.scrollTop += optionBounds.bottom - listBounds.bottom + 6;
  }, [active, expanded, id]);

  const keyboard = (event: React.KeyboardEvent) => {
    if (disabled || event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { if (open) { event.preventDefault(); event.stopPropagation(); close(); } return; }
    if (event.key === "Tab") { if (open) close(menu); return; }
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (open) choose(active); else show(); return; }
    if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
      event.preventDefault();
      if (!open) { show(); return; }
      const step = event.key === "ArrowUp" || event.key === "End" ? -1 : 1;
      let next = event.key === "Home" ? -1 : event.key === "End" ? entries.length : active;
      for (let attempts = 0; attempts < entries.length; attempts++) { next = (next + step + entries.length) % entries.length; if (!entries[next].disabled) { scrollActive.current = true; setActive(next); break; } }
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const now = Date.now();
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + event.key.toLowerCase(), at: now };
      const index = entries.findIndex((entry) => !entry.disabled && entry.label.toLowerCase().startsWith(typed.current.text));
      if (index >= 0) { if (!open) { setPortalTarget(trigger.current?.closest("dialog") ?? document.body); updatePosition(); setOpen(true); } scrollActive.current = true; setActive(index); }
    }
  };

  return <div className="web-select">
    <button ref={trigger} type="button" className="web-select-trigger" role={menu ? undefined : "combobox"} aria-label={label} aria-describedby={`${id}-value`} aria-haspopup={menu ? "menu" : "listbox"} aria-expanded={expanded} aria-controls={`${id}-popup`} aria-required={required || undefined} aria-activedescendant={!menu && expanded ? `${id}-option-${active}` : undefined} aria-busy={!!busyLabel} disabled={disabled} onClick={() => expanded ? close() : show()} onKeyDown={keyboard}>
      <span id={`${id}-value`}>{busyLabel || selected?.label || "请选择"}</span><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
    </button>
    {expanded && portalTarget && createPortal(<div ref={popup} id={`${id}-popup`} className="web-select-popup" role={menu ? "menu" : "listbox"} aria-label={label} tabIndex={-1} aria-activedescendant={menu ? `${id}-option-${active}` : undefined} style={position} onKeyDown={keyboard}>
      {entries.map((entry, index) => <div key={`${entry.action ? "action" : "option"}-${entry.value}`}>
        {entry.group && entry.group !== entries[index - 1]?.group && <div className="web-select-group" role="presentation">{entry.group}</div>}
        {entry.action && index === options.length && <div className="web-select-separator" role="separator" />}
        <div id={`${id}-option-${index}`} role={menu ? entry.action ? "menuitem" : "menuitemradio" : "option"} aria-selected={!menu ? entry.value === value : undefined} aria-checked={menu && !entry.action ? entry.value === value : undefined} aria-disabled={entry.disabled || undefined} className={`web-select-option${active === index ? " is-highlighted" : ""}${!entry.action && entry.value === value ? " is-selected" : ""}`} onPointerMove={() => { if (!entry.disabled) { scrollActive.current = false; setActive(index); } }} onPointerDown={(event) => event.preventDefault()} onClick={() => choose(index)}>
          <span>{entry.label}</span>{!entry.action && entry.value === value && <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="m3 8 3 3 7-7" /></svg>}
        </div>
      </div>)}
    </div>, portalTarget)}
  </div>;
}
