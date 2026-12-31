/**
 * The applications the app menu offers: those that carry this header, so a person can always switch
 * back. Studio lists every application a person may open, and does not say which ones have it.
 */
import type { HeaderClient } from "./app-header-client";
import type { HeaderApp, HeaderData } from "./app-header-model";

/**
 * List here, by `ref` (`app:<id>`), your organization's applications without this header, such as
 * one not built from this template. Studio itself (`factory`) has none and is always left out.
 */
const WITHOUT_HEADER: ReadonlySet<string> = new Set<string>([]);

function carriesHeader(app: HeaderApp): boolean {
  return app.kind !== "factory" && !WITHOUT_HEADER.has(app.ref);
}

/**
 * `app` at its address in `environment`. Studio's own `url` is always Production's, which is right
 * on Production (`environment` is null there) and for an app that is not deployed in this one.
 */
function inEnvironment<T extends HeaderApp>(
  app: T,
  environment: string | null,
): T {
  const here = app.environments?.find(
    ({ name }) => name.toLowerCase() === environment?.toLowerCase(),
  );
  return here
    ? { ...app, url: app.url.replace(/^https?:\/\/[^/]+/, here.origin) }
    : app;
}

/**
 * Studio's answer with only the applications the menu offers, among the pins too, each opening in
 * the environment this page is in (`useEnvironmentLabel`).
 */
export function menuData(
  data: HeaderData,
  environment: string | null,
): HeaderData {
  const apps = data.apps
    .filter(carriesHeader)
    .map((app) => inEnvironment(app, environment));
  const left = new Set(
    data.apps.filter((app) => !carriesHeader(app)).map((app) => app.ref),
  );
  return {
    ...data,
    apps,
    pins: data.pins.filter((ref) => !left.has(ref)),
    // Studio's answer names no environment for an app it does not deploy.
    environment,
  };
}

/**
 * `client` for a menu that shows `menuData(data, …)`. Studio keeps one list of pins for a person
 * everywhere, so a save here keeps the pins this menu does not show.
 */
export function menuClient(
  client: HeaderClient,
  data: HeaderData,
): HeaderClient {
  const shown = new Set(menuData(data, null).pins);
  const others = data.pins.filter((ref) => !shown.has(ref));
  if (others.length === 0) return client;
  return {
    ...client,
    async savePins(pins) {
      const saved = await client.savePins([...pins, ...others]);
      return saved.filter((ref) => !others.includes(ref));
    },
  };
}
