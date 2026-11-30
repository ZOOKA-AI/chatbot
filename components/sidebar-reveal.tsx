"use client";

import { usePathname } from "next/navigation";
import { SidebarToggle } from "@/components/sidebar-toggle";
import { useSidebar } from "@/components/ui/sidebar";

/**
 * Desktop pages outside the chat have no header of their own, so once the sidebar
 * is collapsed (the default for a first visit) nothing on screen could bring it
 * back except the Ctrl/⌘B shortcut. This keeps a toggle in the top corner while the
 * sidebar is closed. Chat pages already carry the same toggle in their header, and
 * phones use the bottom bar's "More".
 */
export function SidebarReveal() {
  const { open, isMobile } = useSidebar();
  const pathname = usePathname();
  const isChatPage = pathname === "/" || pathname.startsWith("/chat/");

  if (open || isMobile || isChatPage) {
    return null;
  }

  return (
    <div className="fixed start-2 top-2 z-30 hidden md:block">
      <SidebarToggle className="bg-background shadow-sm" />
    </div>
  );
}
