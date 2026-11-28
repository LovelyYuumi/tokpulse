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

interface AnchorBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

interface TipCoords {
  left: number;
  top: number;
  ready: boolean;
}

export function TipWrap({
  text,
  shortcut,
  children,
  delayMs = 120,
}: {
  text?: string | null;
  shortcut?: string | null;
  children: ReactNode;
  delayMs?: number;
}) {
  const tipId = useId();
  const [anchor, setAnchor] = useState<AnchorBox | null>(null);
  const [coords, setCoords] = useState<TipCoords>({ left: 0, top: 0, ready: false });
  const timerRef = useRef<number | null>(null);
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

  const scheduleShow = useCallback(
    (el: Element | null, immediate = false) => {
      if (!text || !el) return;
      clearTimer();
      const box = el.getBoundingClientRect();
      const snapshot: AnchorBox = {
        left: box.left,
        top: box.top,
        right: box.right,
        bottom: box.bottom,
        width: box.width,
        height: box.height,
      };
      if (immediate || delayMs <= 0) {
        setAnchor(snapshot);
        return;
      }
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setAnchor(snapshot);
      }, delayMs);
    },
    [clearTimer, delayMs, text],
  );

  useEffect(() => {
    if (!text) hide();
  }, [hide, text]);

  useEffect(() => {
    if (!anchor) return;
    const onDismiss = () => hide();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };
    window.addEventListener("scroll", onDismiss, true);
    window.addEventListener("resize", onDismiss);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("scroll", onDismiss, true);
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [anchor, hide]);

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
  }, [anchor, text, shortcut]);

  if (!text) return <>{children}</>;

  const portal =
    anchor && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={tipRef}
            id={tipId}
            role="tooltip"
            className="ui-tooltip"
            style={{
              position: "fixed",
              left: coords.left,
              top: coords.top,
              opacity: coords.ready ? 1 : 0,
              pointerEvents: "none",
              zIndex: 9999,
            }}
          >
            <span className="ui-tooltip-text">{text}</span>
            {shortcut && <kbd className="ui-tooltip-kbd">{shortcut}</kbd>}
          </div>,
          document.body,
        )
      : null;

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
