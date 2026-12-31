/**
 * Connects `<AppHeader />` to `get-studio-shell` and `${STUDIO_URL}/api/app-header`.
 * Degrades cleanly when `STUDIO_URL` is unreachable or unconfigured in offline local development.
 */
import { useActionQuery, useSession } from "@agent-native/core/client/hooks";
import { AgentToggleButton } from "@agent-native/toolkit/app/chat";
import { IconMessageReport, IconSettings } from "@tabler/icons-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";

import { Button } from "@/components/ui/button";

import {
  createHeaderClient,
  createOfflineHeaderClient,
} from "./app-header-client";
import type { HeaderData } from "./app-header-model";
import { AppHeader } from "./AppHeader";
import { menuClient, menuData } from "./header-apps";
import { useEnvironmentLabel } from "./use-environment-label";

interface StudioShellPayload {
  studioUrl: string | null;
  appId: string;
  appName: string;
  environment: string | null;
  feedbackUrl: string | null;
  idToken: string | null;
  email: string;
  orgId: string | null;
  dataDomains: string[];
  geiSteward: boolean;
}

export function StudioAppHeader() {
  const { session } = useSession();
  const shellQuery = useActionQuery<StudioShellPayload>("get-studio-shell", {});
  const shell = shellQuery.data;
  const environment = useEnvironmentLabel();

  const client = useMemo(() => {
    if (shell?.studioUrl && shell.idToken) {
      return createHeaderClient({
        base: shell.studioUrl,
        token: shell.idToken,
      });
    }
    return createOfflineHeaderClient();
  }, [shell?.studioUrl, shell?.idToken]);

  const [remoteData, setRemoteData] = useState<HeaderData | null>(null);

  useEffect(() => {
    if (!shell?.studioUrl || !shell.idToken) {
      setRemoteData(null);
      return;
    }
    let cancelled = false;
    const page =
      typeof window !== "undefined" ? window.location.href : shell.studioUrl;
    const current = `app:${shell.appId}`;
    client
      .load({ page, current })
      .then((loaded) => {
        if (!cancelled) setRemoteData(loaded);
      })
      .catch(() => {
        if (!cancelled) setRemoteData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [client, shell?.studioUrl, shell?.idToken, shell?.appId]);

  const fallbackEmail = shell?.email ?? session?.email ?? "signed-out@local";
  const appName = shell?.appName ?? "ThinkWork App";
  const currentRef = `app:${shell?.appId ?? "app-replace-me"}`;

  const fallbackData: HeaderData = useMemo(
    () => ({
      person: { email: fallbackEmail, name: null },
      org: { name: shell?.orgId ?? "Workspace" },
      apps: [
        {
          ref: currentRef,
          kind: "app",
          name: appName,
          url: "/",
          lastOpenedAt: null,
        },
      ],
      pins: [],
      current: currentRef,
      environment,
    }),
    [fallbackEmail, shell?.orgId, currentRef, appName, environment],
  );

  const menu = useMemo(
    () =>
      remoteData && {
        data: menuData(remoteData, environment),
        client: menuClient(client, remoteData),
      },
    [remoteData, client, environment],
  );

  const slot = (
    <>
      {shell?.feedbackUrl ? (
        <Button
          variant="ghost"
          size="sm"
          render={
            <a
              href={shell.feedbackUrl}
              target="_blank"
              rel="noopener noreferrer"
            />
          }
        >
          <IconMessageReport aria-hidden />
          Feedback
        </Button>
      ) : null}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Settings"
        render={<Link to="/settings" />}
      >
        <IconSettings aria-hidden />
      </Button>
      <AgentToggleButton showWhenOpen />
    </>
  );

  return (
    <AppHeader
      data={menu?.data ?? fallbackData}
      client={menu?.client ?? client}
      appLabel={menu ? undefined : appName}
      slot={slot}
    />
  );
}
