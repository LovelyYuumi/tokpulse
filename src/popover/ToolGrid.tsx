import { useLayoutEffect, useRef, type ReactNode } from "react";

const ROW_UNIT = 8;
const GAP = 10;

export function ToolGrid({ children, cardIds }: { children: ReactNode; cardIds: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid || typeof ResizeObserver === "undefined") return;
    const cards = Array.from(grid.children) as HTMLElement[];
    const sizeCard = (card: HTMLElement, height: number) => {
      if (height <= 0) return;
      const span = String(Math.ceil((height + GAP) / ROW_UNIT));
      if (card.style.getPropertyValue("--pop-card-span") !== span) card.style.setProperty("--pop-card-span", span);
    };
    // Read natural card heights before changing grid rows. The observer also covers
    // model disclosures, theme/size changes, and switching from the hidden trends tab.
    const heights = cards.map((card) => card.offsetHeight);
    cards.forEach((card, index) => sizeCard(card, heights[index]));
    const observer = new ResizeObserver((entries) => {
      const measured = entries.map(({ target, borderBoxSize }) => {
        const card = target as HTMLElement;
        return { card, height: borderBoxSize?.[0]?.blockSize ?? card.offsetHeight };
      });
      measured.forEach(({ card, height }) => sizeCard(card, height));
    });
    cards.forEach((card) => observer.observe(card, { box: "border-box" }));
    grid.style.setProperty("--pop-grid-row", `${ROW_UNIT}px`);
    grid.dataset.measured = "true";
    return () => observer.disconnect();
  }, [cardIds]);

  return <div ref={ref} className="popover-grid">{children}</div>;
}
