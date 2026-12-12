import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";
import "./picker.css";

export interface PickerOption<T> {
  value: T;
  label: string;
  hint?: string;
  group?: string;
  icon?: string;
  trailing?: ReactNode;
  keepOpen?: boolean;
}

interface PickerProps<T> {
  label: string;
  value: T;
  checkedValues?: readonly T[];
  options: PickerOption<T>[];
  onChange: (value: T) => void;
  className?: string;
  icon?: string;
  trigger?: ReactNode;
  menuWidth?: number;
}

export function Picker<T extends string | number>({
  label, value, checkedValues, options, onChange, icon, className = "", trigger, menuWidth = 158,
}: PickerProps<T>) {
  const id = useId();
  const anchor = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<T | null>(null);
  const search = useRef({ query: "", at: 0 });
  const selected = options.find((option) => option.value === value);
  const open = active !== null && options.length > 0;
  const index = Math.max(0, options.findIndex((option) => option.value === active));
  const close = () => setActive(null);
  const checked = (choice: T) => checkedValues ? checkedValues.includes(choice) : choice === value;
  const choose = (option: PickerOption<T>, pointer = false) => {
    if (option.keepOpen) setActive(option.value);
    else {
      close();
      if (pointer) anchor.current?.blur();
    }
    onChange(option.value);
  };
  const toggle = () => {
    if (open) return close();
    // Safari does not consistently focus a button on pointer activation.
    anchor.current?.focus({ preventScroll: true });
    search.current.query = "";
    setActive(selected?.value ?? options[0]?.value ?? null);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const button = anchor.current!;
    const list = menu.current!;
    function place() {
      const rect = button.getBoundingClientRect();
      const edge = 10;
      const gap = 6;
      const width = Math.min(window.innerWidth - 2 * edge, Math.max(menuWidth, rect.width));
      list.style.width = width + "px";
      list.style.left = Math.max(edge, Math.min(rect.left, window.innerWidth - width - edge)) + "px";
      const below = window.innerHeight - rect.bottom - edge - gap;
      const above = rect.top - edge - gap;
      const height = Math.min(440, list.scrollHeight + 2);
      const up = height > below && above > below;
      list.style.maxHeight = Math.min(440, Math.max(80, up ? above : below)) + "px";
      list.style.top = (up ? rect.top - gap - list.offsetHeight : rect.bottom + gap) + "px";
    }
    function outside(event: Event) {
      const node = event.target as Node;
      if (!list.contains(node) && !button.contains(node)) setActive(null);
    }
    place();
    const resize = new ResizeObserver(place);
    resize.observe(button);
    resize.observe(list);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", outside, true);
    window.addEventListener("resize", place);
    window.addEventListener("blur", close);
    return () => {
      resize.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", outside, true);
      window.removeEventListener("resize", place);
      window.removeEventListener("blur", close);
    };
  }, [open, menuWidth, options.length]);

  useLayoutEffect(() => {
    if (!open) return;
    const list = menu.current!;
    const row = list.querySelector<HTMLElement>('[data-active="true"]');
    if (!row) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = Math.max(0, row.offsetTop - 6);
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight + 6;
    }
  }, [open, index]);

  function keyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const key = event.key;
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey) return;
    if (!open && !["ArrowDown", "ArrowUp", "Enter", " ", "Home", "End"].includes(key)) return;
    event.stopPropagation();
    if (key === "Tab") return close();
    event.preventDefault();
    if (key === "Escape") return close();
    if (key === "Enter" || key === " ") {
      if (event.repeat) return;
      if (open) choose(options[index]);
      else toggle();
      return;
    }
    if (!open) toggle();
    if (key === "Home") setActive(options[0].value);
    else if (key === "End") setActive(options[options.length - 1].value);
    else if (key === "ArrowDown" && open) setActive(options[(index + 1) % options.length].value);
    else if (key === "ArrowUp" && open) setActive(options[(index + options.length - 1) % options.length].value);
    else if (key.length === 1) {
      const at = Date.now();
      const query = (at - search.current.at < 600 ? search.current.query : "") + key.toLowerCase();
      search.current = { query, at };
      const match = options.find((option) => option.label.toLowerCase().startsWith(query));
      if (match) setActive(match.value);
    }
  }

  return (
    <>
      <button type="button" ref={anchor} role="combobox" className={`picker ${className}`}
        aria-label={label} aria-expanded={open} aria-haspopup="listbox" aria-controls={open ? id : undefined}
        aria-activedescendant={open ? id + "-" + index : undefined} disabled={!options.length}
        onClick={toggle} onKeyDown={keyDown} onBlur={close}>
        {icon && <Icon name={icon} size={14} />}
        {trigger ?? <span className="picker-label">{selected?.label ?? label}</span>}
        <Icon name="chevron.down" size={13} />
      </button>
      {open && createPortal(
        <div id={id} ref={menu} role="listbox" aria-multiselectable={checkedValues ? true : undefined} aria-label={label} className="picker-menu"
          onMouseDown={(event) => event.preventDefault()}>
          {options.map((option, i) => (
            <div key={option.value} role="presentation">
              {option.group && <div className="picker-group" aria-hidden="true">{option.group}</div>}
              <div role="option" id={id + "-" + i} aria-selected={checked(option.value)} data-active={i === index}
                onPointerMove={(event) => { if (event.pointerType === "mouse" && active !== option.value) setActive(option.value); }}
                onClick={(event) => choose(option, event.detail > 0)}>
                {option.icon && <Icon name={option.icon} size={15} />}
                <span className="picker-copy">{option.label}{option.hint && <small>{option.hint}</small>}</span>
                {option.trailing}
                <span className="picker-tick">{checked(option.value) && <Icon name="checkmark" size={15} strokeWidth={2.4} />}</span>
              </div>
            </div>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
