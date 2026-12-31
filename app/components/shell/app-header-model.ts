/**
 * Pure data model for ThinkWork's 40px top application switcher bar:
 * the `/api/app-header` payload contract, menu ordering, search filtering,
 * pin mutations, and responsive fold breakpoints.
 */

export type HeaderAppKind = "factory" | "app" | "site";

export interface HeaderApp {
  /** `factory`, `app:<id>` or `site:<id>`. */
  ref: string;
  kind: HeaderAppKind;
  name: string;
  url: string;
  /** Where Studio deploys it, by the environment's name. */
  environments?: { name: string; origin: string }[];
}

export type MenuApp = HeaderApp & { lastOpenedAt: number | null };

export interface HeaderData {
  person: { email: string; name: string | null };
  org: { name: string };
  apps: MenuApp[];
  pins: string[];
  current: string | null;
  environment: string | null;
}

export const MAX_PINS = 20;

const CHIPS_FOLD_WIDTH = 640;
const NARROW_WIDTH = 420;

export type Fold = "full" | "compact" | "narrow";

export function foldFor(width: number): Fold {
  if (width < NARROW_WIDTH) return "narrow";
  if (width < CHIPS_FOLD_WIDTH) return "compact";
  return "full";
}

/** Most recently opened apps first, then never-opened apps, each alphabetically by name. */
export function menuOrder<T extends MenuApp>(apps: readonly T[]): T[] {
  return [...apps].sort((a, b) => {
    if (a.lastOpenedAt !== b.lastOpenedAt) {
      if (a.lastOpenedAt === null) return 1;
      if (b.lastOpenedAt === null) return -1;
      return b.lastOpenedAt - a.lastOpenedAt;
    }
    return a.name.localeCompare(b.name);
  });
}

/** Case-insensitive substring filter over app names. */
export function searchApps<T extends HeaderApp>(
  apps: readonly T[],
  query: string,
): T[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...apps];
  return apps.filter((app) => app.name.toLowerCase().includes(needle));
}

/** Appends `ref` to pins if not already pinned and under `MAX_PINS`. */
export function pinApp(pins: readonly string[], ref: string): string[] {
  if (pins.includes(ref) || pins.length >= MAX_PINS) return [...pins];
  return [...pins, ref];
}

export function unpinApp(pins: readonly string[], ref: string): string[] {
  return pins.filter((pin) => pin !== ref);
}

/** Moves `ref` one slot earlier (-1) or later (1); unchanged at bounds or if unpinned. */
export function movePin(
  pins: readonly string[],
  ref: string,
  by: -1 | 1,
): string[] {
  const from = pins.indexOf(ref);
  const to = from + by;
  if (from < 0 || to < 0 || to >= pins.length) return [...pins];
  const next = [...pins];
  next[from] = next[to]!;
  next[to] = ref;
  return next;
}
