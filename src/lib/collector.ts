import { invoke } from "@tauri-apps/api/core";

export const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

export async function runCollector(args: string[]): Promise<string> {
  if (inTauri) return invoke<string>("run_collector", { args });
  const response = await fetch(`/__tokpulse/collect?${new URLSearchParams(args.map((a) => ["arg", a]))}`);
  if (!response.ok) throw new Error(await response.text());
  return response.text();
}

export async function collectJSON<T>(args: string[]): Promise<T> {
  return JSON.parse(await runCollector(args)) as T;
}

export async function call<T>(command: string, args?: Record<string, unknown>): Promise<T | undefined> {
  if (!inTauri) return undefined;
  return invoke<T>(command, args);
}
