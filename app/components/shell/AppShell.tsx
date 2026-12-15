/**
 * Standard ThinkWork standalone app shell:
 * - Persistent 40px `<StudioAppHeader />` bar
 * - Collapsible right-hand `<AgentSidebar />` AI assistant panel
 * - Scrollable main content viewport
 */
import { HeaderActionsProvider } from "@agent-native/toolkit/app-shell/header-actions";
import { AgentSidebar } from "@agent-native/toolkit/app/chat";
import type { ReactNode } from "react";

import { TAB_ID } from "@/lib/tab-id";

import { StudioAppHeader } from "./StudioAppHeader";

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <HeaderActionsProvider>
      <div className="flex h-screen w-full flex-col overflow-hidden bg-background text-foreground">
        <AgentSidebar
          position="right"
          storageKey="thinkwork-app"
          browserTabId={TAB_ID}
          agentPageHref="/settings/agent"
          responseConnectionSuggestions={false}
          emptyStateText="Ask the assistant about this app or run an action."
          suggestions={[
            "Check application health",
            "What actions are available?",
          ]}
        >
          <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden">
            <StudioAppHeader />
            <main className="min-w-0 flex-1 overflow-y-auto overscroll-contain">
              {children}
            </main>
          </div>
        </AgentSidebar>
      </div>
    </HeaderActionsProvider>
  );
}
