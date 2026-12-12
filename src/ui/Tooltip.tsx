import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { CircleQuestionMark } from "lucide-react";
import { L } from "../lib/i18n";

interface TipCoords {
  left: number;
  top: number;
  ready: boolean;
}

interface TipProps {
  text?: string | null;
  shortcut?: string | null;
  children?: ReactNode;
  delayMs?: number;
}

export function TipWrap(props: TipProps & { children: ReactNode }) {
  return props.text ? <TooltipAnchor {...props} /> : <>{props.children}</>;
}

export function HelpLabel({ label, help }: { label: string; help?: string }) {
  if (!help) return <>{label}</>;
  return (
    <span className="help-label">
      <span>{label}</span>
      <TooltipAnchor helpLabel={label} text={help} delayMs={180} />
    </span>
  );
}

function TooltipAnchor({
  text,
  shortcut,
  children,
  delayMs = 120,
  helpLabel,
}: TipProps & { helpLabel?: string }) {
  const tipId = useId();
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const [coords, setCoords] = useState<TipCoords>({ left: 0, top: 0, ready: false });
  const timerRef = useRef<number | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const tipRef = useRef<HTMLDivElement | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const hide = useCallback(() => {
    clearTimer();
    setAnchor(null);
    setCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev));
  }, [clearTimer]);

  // Allow the pointer to cross the small gap between the question mark and its explanation.
  const leaveHelp = () => {
    clearTimer();
    if (anchor) timerRef.current = window.setTimeout(hide, 150);
  };

  const scheduleShow = useCallback(
    (el: Element | null, immediate = false) => {
      if (!text || !el) return;
      clearTimer();
      const show = () => {
        timerRef.current = null;
        if (!el.isConnected || document.hidden || (!immediate && !el.matches(":hover"))) return;
        setAnchor(el.getBoundingClientRect());
      };
      if (immediate || delayMs <= 0) show();
      else timerRef.current = window.setTimeout(show, delayMs);
    },
    [clearTimer, delayMs, text],
  );

  useEffect(() => {
    if (!anchor) return;
    const onDismiss = () => hide();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      if (helpLabel) {
        e.preventDefault();
        e.stopPropagation();
      }
      hide();
    };
    const outside = (event: Event) => {
      const node = event.target as Node;
      if (!buttonRef.current?.contains(node) && !tipRef.current?.contains(node)) hide();
    };
    if (helpLabel) {
      window.addEventListener("pointerdown", outside, true);
      window.addEventListener("focusin", outside, true);
      window.addEventListener("blur", onDismiss);
      document.addEventListener("visibilitychange", onDismiss);
    }
    window.addEventListener("scroll", onDismiss, true);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("keydown", onKeyDown, !!helpLabel);
    return () => {
      window.removeEventListener("scroll", onDismiss, true);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("keydown", onKeyDown, !!helpLabel);
      if (helpLabel) {
        window.removeEventListener("pointerdown", outside, true);
        window.removeEventListener("focusin", outside, true);
        window.removeEventListener("blur", onDismiss);
        document.removeEventListener("visibilitychange", onDismiss);
      }
    };
  }, [anchor, hide, helpLabel]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  useLayoutEffect(() => {
    if (!anchor || !tipRef.current) return;
    const tipBox = tipRef.current.getBoundingClientRect();
    const pad = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const centeredLeft = anchor.left + anchor.width / 2 - tipBox.width / 2;
    const maxLeft = Math.max(pad, vw - tipBox.width - pad);
    const left = Math.min(maxLeft, Math.max(pad, centeredLeft));

    const aboveTop = anchor.top - tipBox.height - 6;
    const belowTop = anchor.bottom + 6;
    let top: number;
    if (aboveTop >= 4) {
      top = aboveTop;
    } else if (belowTop + tipBox.height <= vh - 4) {
      top = belowTop;
    } else {
      top = Math.min(Math.max(4, vh - tipBox.height - 4), Math.max(4, aboveTop));
    }

    setCoords({ left: Math.round(left), top: Math.round(top), ready: true });
  }, [anchor, text, shortcut, helpLabel]);

  const portal =
    anchor && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={tipRef}
            id={tipId}
            role="tooltip"
            className={helpLabel ? "ui-tooltip help-tip" : "ui-tooltip"}
            onMouseEnter={helpLabel ? clearTimer : undefined}
            onMouseLeave={helpLabel ? leaveHelp : undefined}
            style={{
              position: "fixed",
              left: coords.left,
              top: coords.top,
              opacity: coords.ready ? 1 : 0,
              pointerEvents: helpLabel ? "auto" : "none",
              zIndex: 9999,
            }}
          >
            {helpLabel && <strong>{helpLabel}</strong>}
            <span className="ui-tooltip-text">{text}</span>
            {shortcut && <kbd className="ui-tooltip-kbd">{shortcut}</kbd>}
          </div>,
          document.body,
        )
      : null;

  if (helpLabel) {
    return (
      <>
        <button type="button" ref={buttonRef} className="help-trigger"
          aria-label={L("%@的说明", helpLabel)} aria-describedby={anchor ? tipId : undefined}
          onMouseEnter={(e) => anchor ? clearTimer() : scheduleShow(e.currentTarget)}
          onMouseLeave={leaveHelp}
          onFocus={(e) => scheduleShow(e.currentTarget, true)}
          onClick={(e) => scheduleShow(e.currentTarget, true)}
          onBlur={hide}>
          <CircleQuestionMark size={14} strokeWidth={1.8} aria-hidden="true" />
        </button>
        {portal}
      </>
    );
  }

  if (isValidElement(children) && typeof children.type === "string") {
    const child = children as ReactElement<Record<string, unknown>>;
    const props = child.props;
    const origEnter = props.onMouseEnter as ((e: MouseEvent<Element>) => void) | undefined;
    const origLeave = props.onMouseLeave as ((e: MouseEvent<Element>) => void) | undefined;
    const origDown = props.onPointerDown as ((e: PointerEvent<Element>) => void) | undefined;
    const origFocus = props.onFocus as ((e: FocusEvent<Element>) => void) | undefined;
    const origBlur = props.onBlur as ((e: FocusEvent<Element>) => void) | undefined;

    return (
      <>
        {cloneElement(child, {
          "aria-describedby": anchor ? tipId : (props["aria-describedby"] as string | undefined),
          onMouseEnter: (e: MouseEvent<Element>) => {
            origEnter?.(e);
            scheduleShow(e.currentTarget, false);
          },
          onMouseLeave: (e: MouseEvent<Element>) => {
            origLeave?.(e);
            hide();
          },
          onPointerDown: (e: PointerEvent<Element>) => {
            origDown?.(e);
            hide();
          },
          onFocus: (e: FocusEvent<Element>) => {
            origFocus?.(e);
            scheduleShow(e.currentTarget, true);
          },
          onBlur: (e: FocusEvent<Element>) => {
            origBlur?.(e);
            hide();
          },
        })}
        {portal}
      </>
    );
  }

  return (
    <>
      <span
        className="tip-wrap-anchor"
        aria-describedby={anchor ? tipId : undefined}
        style={{ display: "inline-flex", alignItems: "center", minWidth: 0 }}
        onMouseEnter={(e) => scheduleShow(e.currentTarget, false)}
        onMouseLeave={hide}
        onPointerDown={hide}
        onFocus={(e) => scheduleShow(e.currentTarget, true)}
        onBlur={hide}
      >
        {children}
      </span>
      {portal}
    </>
  );
}
