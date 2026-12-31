import { useActionQuery } from "@agent-native/core/client/hooks";
import {
  AccountSettingsCard,
  registerSettingsPages,
  SettingsTabsPage,
  useAgentSettingsTabs,
} from "@agent-native/toolkit/app/settings";
import { IconLogout } from "@tabler/icons-react";

import { SignOutPage } from "@/components/SignOutPage";

registerSettingsPages([
  {
    id: "sign-out",
    group: "account",
    order: 100,
    label: "Sign out",
    icon: IconLogout,
    component: SignOutPage,
  },
]);

export function meta() {
  return [{ title: "Settings - ThinkWork App" }];
}

export default function SettingsRoute() {
  const agentSettingsTabs = useAgentSettingsTabs();
  const shell = useActionQuery("get-studio-shell", {});
  return (
    <SettingsTabsPage
      appName={shell.data?.appName ?? "ThinkWork App"}
      account={<AccountSettingsCard />}
      extraTabs={agentSettingsTabs}
    />
  );
}
