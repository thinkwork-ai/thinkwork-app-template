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
  return (
    <SettingsTabsPage
      account={<AccountSettingsCard />}
      extraTabs={agentSettingsTabs}
    />
  );
}
