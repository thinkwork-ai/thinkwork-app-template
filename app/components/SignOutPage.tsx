/** `/settings/sign-out`: who is signed in, and a way to leave the app and stay out. */
import { signOut } from "@agent-native/core/client/sign-out";
import { useSession } from "@agent-native/core/client/hooks";
import { SettingsGroup, SettingsRow } from "@agent-native/toolkit/app/settings";
import { useState } from "react";

import { Button } from "@/components/ui/button";

export function SignOutPage() {
  const { session } = useSession();
  const [leaving, setLeaving] = useState(false);
  return (
    <SettingsGroup>
      <SettingsRow
        id="sign-out"
        label="Signed in as"
        description={session?.email}
        control={
          <Button
            variant="outline"
            size="sm"
            disabled={leaving}
            onClick={() => {
              setLeaving(true);
              // Without `manual`, the sign-in page would sign the person straight back in.
              void signOut({ redirectTo: "/sign-in?manual=1" }).catch(() =>
                setLeaving(false),
              );
            }}
          >
            Sign out
          </Button>
        }
      />
    </SettingsGroup>
  );
}
