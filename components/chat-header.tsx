"use client";

import { LayoutGrid } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { memo } from "react";
import { useWindowSize } from "usehooks-ts";
import { ConnectorStatusPanel } from "@/components/agent/connector-status-panel";
import { useBilling } from "@/components/billing-provider";
import { ManageAccountButton } from "@/components/manage-account-button";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { Button } from "@/components/ui/button";
import { UpgradeButton } from "@/components/upgrade-button";
import { PlusIcon } from "./icons";
import { useSidebar } from "./ui/sidebar";
import { VisibilitySelector, type VisibilityType } from "./visibility-selector";

function PureChatHeader({
  chatId,
  selectedVisibilityType,
  isReadonly,
}: {
  chatId: string;
  selectedVisibilityType: VisibilityType;
  isReadonly: boolean;
}) {
  const router = useRouter();
  const { open } = useSidebar();
  const { isGuest, lang } = useBilling();
  const toolsLabel = lang === "ar" ? "أدوات مساحة العمل" : "Workspace tools";

  const { width: windowWidth } = useWindowSize();

  return (
    <header className="sticky top-0 flex items-center gap-2 bg-background px-2 py-1.5 md:px-2">
      <SidebarToggle />
      {!isGuest && (
        <Button
          asChild
          className="size-11 shrink-0 md:hidden"
          size="icon"
          variant="ghost"
        >
          <Link
            aria-label={toolsLabel}
            href="/workspace/home"
            title={toolsLabel}
          >
            <LayoutGrid aria-hidden="true" className="size-5" />
          </Link>
        </Button>
      )}

      {(!open || windowWidth < 768) && (
        <Button
          className="order-2 ml-auto h-8 px-2 md:order-1 md:ml-0 md:h-fit md:px-2"
          onClick={() => {
            router.push("/");
            router.refresh();
          }}
          variant="outline"
        >
          <PlusIcon />
          <span className="md:sr-only">New Chat</span>
        </Button>
      )}

      {!isReadonly && !isGuest && (
        <VisibilitySelector
          chatId={chatId}
          className="order-1 md:order-2"
          selectedVisibilityType={selectedVisibilityType}
        />
      )}

      <div className="order-3 ml-auto flex items-center gap-2">
        {!isReadonly && !isGuest && <ConnectorStatusPanel chatId={chatId} />}
        <ManageAccountButton />
        <UpgradeButton />
      </div>
    </header>
  );
}

export const ChatHeader = memo(PureChatHeader, (prevProps, nextProps) => {
  return (
    prevProps.chatId === nextProps.chatId &&
    prevProps.selectedVisibilityType === nextProps.selectedVisibilityType &&
    prevProps.isReadonly === nextProps.isReadonly
  );
});
