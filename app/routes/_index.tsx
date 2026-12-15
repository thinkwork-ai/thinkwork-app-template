import { useActionQuery } from "@agent-native/core/client/hooks";
import { IconCheck, IconDatabase, IconShieldLock } from "@tabler/icons-react";

interface HealthResponse {
  ok: boolean;
  database: string;
  appId: string;
  appName: string;
  framework: string;
  frameworkVersion: string;
  timestamp: string;
}

interface StudioShellResponse {
  studioUrl: string | null;
  appId: string;
  appName: string;
  email: string;
  orgId: string | null;
  dataDomains: string[];
  geiSteward: boolean;
}

export function meta() {
  return [{ title: "ThinkWork App" }];
}

export default function IndexRoute() {
  const health = useActionQuery<HealthResponse>("get-app-health", {});
  const shell = useActionQuery<StudioShellResponse>("get-studio-shell", {});

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-6 py-10">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-medium tracking-wider text-muted-foreground uppercase">
          ThinkWork Golden Scaffold
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">
          {shell.data?.appName ?? "ThinkWork App"}
        </h1>
        <p className="text-sm text-muted-foreground">
          Standalone Agent-Native 0.208.0 application pre-wired with Studio OIDC
          sign-in, the ThinkWork AppHeader switcher, ODS-ready UUIDv7 cross
          references, and an in-app AI assistant.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <section className="rounded-lg border bg-card p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <IconCheck className="size-4 text-emerald-600" aria-hidden />
            Application Health
          </div>
          <p className="text-sm text-muted-foreground">
            {health.isLoading
              ? "Checking..."
              : health.data?.ok
                ? `Healthy (${health.data.framework} ${health.data.frameworkVersion})`
                : "Unavailable"}
          </p>
        </section>

        <section className="rounded-lg border bg-card p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <IconShieldLock className="size-4 text-sky-600" aria-hidden />
            Studio Identity
          </div>
          <p className="truncate text-sm text-muted-foreground">
            {shell.data?.email ?? "Authenticated session"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            Org: {shell.data?.orgId ?? "unassigned"}
            {shell.data?.geiSteward ? " · GEI Steward" : ""}
          </p>
        </section>

        <section className="rounded-lg border bg-card p-4">
          <div className="mb-2 flex items-center gap-2 text-sm font-medium">
            <IconDatabase className="size-4 text-amber-600" aria-hidden />
            Data Domains
          </div>
          <p className="text-sm text-muted-foreground">
            {shell.data?.dataDomains?.length
              ? shell.data.dataDomains.join(", ")
              : "None assigned"}
          </p>
        </section>
      </div>
    </div>
  );
}
