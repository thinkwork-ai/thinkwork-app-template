/**
 * ThinkWork 40px top application switcher bar:
 * `ThinkWork / <App Name> ▾ / <Environment>`, pinned app chips, host slot controls, and user avatar.
 */
import {
  IconArrowDown,
  IconArrowUp,
  IconDots,
  IconPin,
  IconPinnedOff,
} from "@tabler/icons-react";
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from "@/components/ui/combobox";
import { InitialsAvatar } from "@/components/ui/initials-avatar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

import type { HeaderClient } from "./app-header-client";
import {
  foldFor,
  type HeaderData,
  type MenuApp,
  menuOrder,
  movePin,
  pinApp,
  searchApps,
  unpinApp,
} from "./app-header-model";

export interface AppHeaderProps {
  data: HeaderData;
  client: HeaderClient;
  navigate?: (url: string) => void;
  slot?: ReactNode;
  appLabel?: string;
  linkTarget?: "_self" | "_top";
  onMenuOpenChange?: (open: boolean) => void;
}

const SAVE_FAILED = "Your pins could not be saved.";

function defaultNavigate(target: "_self" | "_top") {
  return (url: string) => {
    const view = target === "_top" ? (window.top ?? window) : window;
    view.location.href = url;
  };
}

function Separator() {
  return (
    <span aria-hidden className="shrink-0 text-muted-foreground">
      /
    </span>
  );
}

const keepEnter = (event: KeyboardEvent) => {
  if (event.key === "Enter") event.stopPropagation();
};

export function AppHeader({
  data,
  client,
  navigate,
  slot,
  appLabel,
  linkTarget = "_self",
  onMenuOpenChange,
}: AppHeaderProps) {
  const go = navigate ?? defaultNavigate(linkTarget);
  const root = useRef<HTMLElement>(null);
  const [width, setWidth] = useState<number | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pins, setPins] = useState<string[]>(data.pins);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const highlighted = useRef<string | undefined>(undefined);
  const confirmed = useRef<string[]>(data.pins);
  const saving = useRef(false);
  const waiting = useRef<string[] | null>(null);

  useEffect(() => {
    setPins(data.pins);
    confirmed.current = data.pins;
  }, [data.pins]);

  useEffect(() => {
    const element = root.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) setWidth(entry.contentRect.width);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const fold = width === null ? "full" : foldFor(width);

  const apps = useMemo(() => menuOrder(data.apps), [data.apps]);
  const byRef = useMemo(
    () => new Map(apps.map((app) => [app.ref, app])),
    [apps],
  );
  const pinned = pins.flatMap((ref) => {
    const app = byRef.get(ref);
    return app ? [app] : [];
  });
  const current = data.current ? byRef.get(data.current) : undefined;
  const label = appLabel ?? current?.name ?? "Apps";
  const person = data.person.name?.trim() || data.person.email;

  function choose(app: MenuApp) {
    client.recordVisit(app.ref).catch(() => undefined);
    go(app.url);
  }

  function changePins(next: string[], note: string) {
    if (next.join("\n") === pins.join("\n")) return;
    setPins(next);
    setError(null);
    setAnnouncement(note);
    waiting.current = next;
    if (!saving.current) void sendPins();
  }

  async function sendPins() {
    saving.current = true;
    while (waiting.current) {
      const sending = waiting.current;
      waiting.current = null;
      try {
        const saved = await client.savePins(sending);
        confirmed.current = saved;
        if (!waiting.current) setPins(saved);
      } catch {
        if (waiting.current) continue;
        setPins(confirmed.current);
        setError(SAVE_FAILED);
        setAnnouncement(SAVE_FAILED);
      }
    }
    saving.current = false;
  }

  function togglePin(app: MenuApp) {
    if (pins.includes(app.ref)) {
      changePins(unpinApp(pins, app.ref), `${app.name} unpinned`);
      return;
    }
    const next = pinApp(pins, app.ref);
    changePins(
      next,
      `${app.name} pinned, position ${next.length} of ${next.length}`,
    );
  }

  function move(app: MenuApp, by: -1 | 1) {
    const next = movePin(pins, app.ref, by);
    changePins(
      next,
      `${app.name} moved to position ${next.indexOf(app.ref) + 1} of ${next.length}`,
    );
  }

  function changeOpen(next: boolean) {
    setOpen(next);
    if (!next) setQuery("");
    onMenuOpenChange?.(next);
  }

  const matches = searchApps(apps, query);
  const grouped = fold !== "full" && pinned.length > 0;
  const pinnedMatches = grouped
    ? matches.filter((app) => pins.includes(app.ref))
    : [];
  const rest = grouped
    ? matches.filter((app) => !pins.includes(app.ref))
    : matches;
  const refs = apps.map((app) => app.ref);
  const shownRefs = [...pinnedMatches, ...rest].map((app) => app.ref);

  const row = (app: MenuApp) => {
    const isPinned = pins.includes(app.ref);
    const position = pins.indexOf(app.ref);
    return (
      <div
        key={app.ref}
        className="group/row flex min-w-0 items-center gap-0.5 rounded-md has-[[data-highlighted]]:bg-accent"
      >
        <ComboboxItem
          value={app.ref}
          indicator={false}
          aria-label={app.name}
          className="min-w-0 flex-1 data-highlighted:bg-transparent"
        >
          <span className="min-w-0 flex-1 truncate" title={app.name}>
            {app.name}
          </span>
          {app.ref === data.current ? (
            <span className="shrink-0 text-xs text-muted-foreground">
              Current
            </span>
          ) : null}
        </ComboboxItem>
        {isPinned ? (
          <>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${app.name} up`}
              disabled={position === 0}
              onClick={() => move(app, -1)}
              onKeyDown={keepEnter}
            >
              <IconArrowUp aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Move ${app.name} down`}
              disabled={position === pins.length - 1}
              onClick={() => move(app, 1)}
              onKeyDown={keepEnter}
            >
              <IconArrowDown aria-hidden />
            </Button>
          </>
        ) : null}
        <Button
          variant="ghost"
          size="icon-xs"
          aria-label={isPinned ? `Unpin ${app.name}` : `Pin ${app.name}`}
          aria-pressed={isPinned}
          onClick={() => togglePin(app)}
          onKeyDown={keepEnter}
        >
          {isPinned ? <IconPinnedOff aria-hidden /> : <IconPin aria-hidden />}
        </Button>
      </div>
    );
  };

  return (
    <header
      ref={root}
      data-slot="app-header"
      data-fold={fold}
      className="flex h-10 w-full min-w-0 shrink-0 items-center gap-2 border-b bg-background px-3 text-sm text-foreground"
    >
      <nav
        aria-label="Applications"
        className="flex min-w-0 flex-1 items-center gap-1.5"
      >
        <span className="shrink-0 font-semibold">ThinkWork</span>
        <Separator />
        <Combobox
          // The list hides itself as empty unless it is told what it holds, in the order shown.
          items={refs}
          filteredItems={shownRefs}
          itemToStringLabel={(ref: string) => byRef.get(ref)?.name ?? ""}
          value={null}
          onValueChange={(ref) => {
            if (typeof ref !== "string") return;
            const app = byRef.get(ref);
            if (app) choose(app);
          }}
          inputValue={query}
          onInputValueChange={setQuery}
          onItemHighlighted={(ref) => {
            highlighted.current = typeof ref === "string" ? ref : undefined;
          }}
          autoHighlight
          open={open}
          onOpenChange={changeOpen}
        >
          <ComboboxTrigger
            render={
              <Button
                variant="ghost"
                size="sm"
                className="min-w-0 shrink gap-1 px-1.5 font-medium"
              />
            }
            role="button"
            aria-label={`Switch app, now ${label}`}
            onKeyDown={(event) => {
              if (event.key.length === 1 && event.key !== " ") {
                event.preventBaseUIHandler();
              }
            }}
          >
            <span className="min-w-0 truncate" data-slot="app-header-app">
              {label}
            </span>
            <span aria-hidden className="shrink-0 text-muted-foreground">
              ▾
            </span>
          </ComboboxTrigger>
          <ComboboxContent
            sideOffset={6}
            className="max-h-(--available-height) w-80 max-w-[calc(100vw-2rem)] gap-1 p-1.5"
            onFocus={(event: FocusEvent) => {
              if (event.target instanceof HTMLButtonElement) {
                (
                  event as FocusEvent & { preventBaseUIHandler: () => void }
                ).preventBaseUIHandler();
              }
            }}
          >
            <ComboboxInput
              type="search"
              aria-label="Search apps"
              placeholder="Search apps"
              onKeyDown={(event) => {
                if (event.key !== "Enter" || !event.shiftKey) return;
                event.preventDefault();
                event.preventBaseUIHandler();
                const app = highlighted.current
                  ? byRef.get(highlighted.current)
                  : undefined;
                if (app) togglePin(app);
              }}
            />
            {matches.length === 0 ? (
              <p className="px-2 py-3 text-sm text-muted-foreground">
                No matching apps
              </p>
            ) : null}
            <ComboboxList aria-label="Your apps" className="max-h-80">
              {pinnedMatches.length > 0 ? (
                <div role="group" aria-label="Pinned">
                  <p
                    aria-hidden
                    className="px-2 pt-1 pb-0.5 text-xs font-medium text-muted-foreground"
                  >
                    Pinned
                  </p>
                  {pinnedMatches.map(row)}
                </div>
              ) : null}
              {grouped && pinnedMatches.length > 0 && rest.length > 0 ? (
                <p
                  aria-hidden
                  className="px-2 pt-2 pb-0.5 text-xs font-medium text-muted-foreground"
                >
                  All apps
                </p>
              ) : null}
              {rest.map(row)}
            </ComboboxList>
            <p className="px-2 pt-1 text-xs text-muted-foreground">
              Shift+Enter pins or unpins the highlighted app
            </p>
          </ComboboxContent>
        </Combobox>
        {data.environment && fold !== "narrow" ? (
          <>
            <Separator />
            <span
              className="shrink-0 truncate text-muted-foreground"
              data-slot="app-header-environment"
            >
              {data.environment}
            </span>
          </>
        ) : null}
        {fold === "full" && pinned.length > 0 ? (
          <ul
            aria-label="Pinned apps"
            className="ml-2 flex min-w-0 items-center gap-1 overflow-hidden"
          >
            {pinned.map((app) => (
              <li key={app.ref} className="shrink-0">
                <button
                  type="button"
                  className="inline-flex h-6 max-w-40 items-center rounded-full border px-2 text-xs font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  title={app.name}
                  aria-description="Alt+Left or Alt+Right moves it"
                  onClick={() => choose(app)}
                  onKeyDown={(event) => {
                    if (!event.altKey) return;
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight")
                      return;
                    event.preventDefault();
                    move(app, event.key === "ArrowLeft" ? -1 : 1);
                  }}
                >
                  <span className="truncate">{app.name}</span>
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </nav>
      {error ? (
        <span role="alert" className="shrink-0 text-xs text-destructive">
          {error}
        </span>
      ) : null}
      {slot ? (
        fold === "narrow" ? (
          <Popover>
            <PopoverTrigger
              render={
                <Button variant="ghost" size="icon-sm" aria-label="More" />
              }
            >
              <IconDots aria-hidden />
            </PopoverTrigger>
            <PopoverContent align="end" className="flex w-auto flex-col gap-1">
              {slot}
            </PopoverContent>
          </Popover>
        ) : (
          <div className="flex shrink-0 items-center gap-1">{slot}</div>
        )
      ) : null}
      <span className="flex shrink-0 items-center gap-1.5">
        <InitialsAvatar name={person} />
        {fold === "narrow" ? null : (
          <span className="max-w-40 truncate text-muted-foreground">
            {person}
          </span>
        )}
      </span>
      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </header>
  );
}
