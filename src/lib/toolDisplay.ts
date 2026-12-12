// Old versions used "signals" for the list and an empty array for explicitly expanded cards.
export function homeView(value: unknown) {
  return value === "cards" ? "cards" : "signals";
}

export function collapsedTools(value: unknown, allIds: string[]) {
  return Array.isArray(value) && value.every((id) => typeof id === "string")
    ? [...new Set<string>(value)]
    : allIds;
}

export function setToolsOpen(collapsed: string[], visibleIds: string[], open: boolean) {
  const next = new Set(collapsed);
  for (const id of visibleIds) {
    if (open) next.delete(id);
    else next.add(id);
  }
  return Array.from(next);
}
