import type { LucideIcon } from "lucide-react";
import {
  Bell,
  Bot,
  BriefcaseBusiness,
  Cable,
  CalendarClock,
  CreditCard,
  FileText,
  Globe,
  House,
  LifeBuoy,
  Mail,
  MessageSquareText,
  Palette,
  Settings,
  Share2,
  ShieldCheck,
  Sparkles,
  Tv,
  UserRound,
  Users,
} from "lucide-react";

type NavigationSection = "agents" | "work" | "workspace" | "help";

interface NavigationItem {
  id: string;
  href: string;
  icon: LucideIcon;
  labelAr: string;
  labelEn: string;
  workspaceOnly: boolean;
  section: NavigationSection;
  capability?: boolean;
  platformAdminOnly?: boolean;
  workspaceAdminOnly?: boolean;
}

export type WorkspaceNavigationRole =
  | "owner"
  | "admin"
  | "member"
  | null
  | undefined;

export const navigationSections: {
  id: NavigationSection;
  labelAr: string;
  labelEn: string;
}[] = [
  { id: "agents", labelAr: "الوكلاء", labelEn: "Agents" },
  { id: "work", labelAr: "العمل", labelEn: "Work" },
  { id: "workspace", labelAr: "مساحة العمل", labelEn: "Workspace" },
  { id: "help", labelAr: "المساعدة والموارد", labelEn: "Help and resources" },
];

export const workspaceNavigation: NavigationItem[] = [
  {
    id: "home",
    href: "/workspace/home",
    icon: House,
    labelAr: "الرئيسية",
    labelEn: "Home",
    workspaceOnly: true,
    section: "agents",
  },
  {
    id: "chat",
    href: "/",
    icon: MessageSquareText,
    labelAr: "الدردشة والنماذج",
    labelEn: "Chat and models",
    workspaceOnly: true,
    section: "agents",
  },
  {
    id: "agents",
    href: "/workspace/agents",
    icon: Bot,
    labelAr: "الوكلاء",
    labelEn: "Agents",
    workspaceOnly: true,
    section: "agents",
    capability: true,
  },
  {
    id: "studio",
    href: "/studio",
    icon: Palette,
    labelAr: "الاستوديو",
    labelEn: "Studio",
    workspaceOnly: true,
    section: "work",
    capability: true,
  },
  {
    id: "workspace-studio",
    href: "/workspace/studio",
    icon: Palette,
    labelAr: "لوحة تحكم الاستوديو",
    labelEn: "Studio console",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "integrations-hub",
    href: "/workspace/integrations",
    icon: Cable,
    labelAr: "مركز التكاملات",
    labelEn: "Integrations hub",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "workspace-usage",
    href: "/workspace/usage",
    icon: CreditCard,
    labelAr: "استهلاك مساحة العمل",
    labelEn: "Workspace usage",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "channels",
    href: "/settings/channels",
    icon: Bell,
    labelAr: "قنوات التواصل",
    labelEn: "Channels",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "mcp",
    href: "/settings/mcp",
    icon: Cable,
    labelAr: "ربط MCP",
    labelEn: "MCP connection",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "agent-commands",
    href: "/workspace/agent/commands",
    icon: Bot,
    labelAr: "أوامر الوكلاء",
    labelEn: "Agent commands",
    workspaceOnly: true,
    section: "agents",
  },
  {
    id: "growth-admin",
    href: "/workspace/admin/growth",
    icon: ShieldCheck,
    labelAr: "إدارة النمو",
    labelEn: "Growth admin",
    workspaceOnly: true,
    section: "workspace",
    platformAdminOnly: true,
  },
  {
    id: "base44",
    href: "/workspace/base44",
    icon: ShieldCheck,
    labelAr: "Base44 (العلامة البيضاء)",
    labelEn: "Base44 white label",
    workspaceOnly: true,
    section: "workspace",
    platformAdminOnly: true,
  },
  {
    id: "integrations",
    href: "/settings/integrations",
    icon: Cable,
    labelAr: "التكاملات",
    labelEn: "Integrations",
    workspaceOnly: true,
    section: "work",
    capability: true,
  },
  {
    id: "projects",
    href: "/workspace/projects",
    icon: BriefcaseBusiness,
    labelAr: "المشاريع",
    labelEn: "Projects",
    workspaceOnly: true,
    section: "work",
    capability: true,
  },
  {
    id: "documents",
    href: "/workspace/documents",
    icon: FileText,
    labelAr: "المستندات",
    labelEn: "Documents",
    workspaceOnly: true,
    section: "work",
    capability: true,
  },
  {
    id: "automations",
    href: "/workspace/automations",
    icon: Sparkles,
    labelAr: "الأتمتة",
    labelEn: "Automations",
    workspaceOnly: true,
    section: "work",
    capability: true,
  },
  {
    id: "schedules",
    href: "/workspace/schedules",
    icon: CalendarClock,
    labelAr: "المهام المجدولة",
    labelEn: "Scheduled tasks",
    workspaceOnly: true,
    section: "work",
    capability: true,
  },
  {
    id: "browser",
    href: "/workspace/browser",
    icon: Globe,
    labelAr: "المتصفح",
    labelEn: "Browser",
    workspaceOnly: true,
    section: "work",
    capability: true,
  },
  {
    id: "usage",
    href: "/settings/usage",
    icon: CreditCard,
    labelAr: "الاستخدام والحدود",
    labelEn: "Usage and limits",
    workspaceOnly: true,
    section: "workspace",
    capability: true,
  },
  {
    id: "settings",
    href: "/settings",
    icon: Settings,
    labelAr: "كل الإعدادات",
    labelEn: "All settings",
    workspaceOnly: true,
    section: "workspace",
    capability: true,
  },
  {
    id: "notifications",
    href: "/settings#notifications",
    icon: Bell,
    labelAr: "الإشعارات · غير متاحة بعد",
    labelEn: "Notifications · Not ready",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "admin-center",
    href: "/admin",
    icon: ShieldCheck,
    labelAr: "مركز إدارة المنصة",
    labelEn: "Platform admin center",
    workspaceOnly: true,
    section: "workspace",
    platformAdminOnly: true,
  },
  {
    id: "n8n-admin",
    href: "/workspace/admin/n8n",
    icon: Cable,
    labelAr: "أتمتة n8n",
    labelEn: "n8n automation",
    workspaceOnly: true,
    section: "workspace",
    workspaceAdminOnly: true,
  },
  {
    id: "live-browser",
    href: "/workspace/live-browser",
    icon: Cable,
    labelAr: "المتصفح المباشر",
    labelEn: "Live browser",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "mail",
    href: "/workspace/mail",
    icon: Mail,
    labelAr: "بريد ZOOKA · معاينة",
    labelEn: "ZOOKA Mail · Review",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "operations-agent",
    href: "/workspace/agent",
    icon: Bot,
    labelAr: "الوكيل التنفيذي",
    labelEn: "Operations agent",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "commander",
    href: "/workspace/commander",
    icon: Bot,
    labelAr: "القائد",
    labelEn: "Commander",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "skills",
    href: "/workspace/skills",
    icon: Sparkles,
    labelAr: "المهارات",
    labelEn: "Skills",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "actions",
    href: "/workspace/actions",
    icon: Bot,
    labelAr: "الإجراءات الجاهزة",
    labelEn: "Action catalog",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "security",
    href: "/workspace/security",
    icon: ShieldCheck,
    labelAr: "الأمان",
    labelEn: "Security",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "launch",
    href: "/workspace/launch",
    icon: BriefcaseBusiness,
    labelAr: "إطلاق النشاط",
    labelEn: "Business launch",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "media-studio",
    href: "/dashboard/studio",
    icon: FileText,
    labelAr: "استوديو الوسائط · تجريبي",
    labelEn: "Media studio · Preview",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "work-assistant",
    href: "/?mode=work",
    icon: BriefcaseBusiness,
    labelAr: "مساعد العمل",
    labelEn: "Work assistant",
    workspaceOnly: true,
    section: "work",
  },
  {
    id: "explore",
    href: "/explore",
    icon: BriefcaseBusiness,
    labelAr: "اكتشف المنصة",
    labelEn: "Explore platform",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "platform-readiness",
    href: "/platform-readiness",
    icon: Settings,
    labelAr: "الجاهزية والحدود",
    labelEn: "Readiness and limits",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "chats-content",
    href: "/",
    icon: FileText,
    labelAr: "المحادثات والمحتوى",
    labelEn: "Chats and content",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "workspace-settings",
    href: "/workspace",
    icon: Settings,
    labelAr: "إعدادات مساحة العمل",
    labelEn: "Workspace settings",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "plan",
    href: "/workspace/billing",
    icon: CreditCard,
    labelAr: "الباقة والاستخدام",
    labelEn: "Plan and usage",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "rewards",
    href: "/workspace/rewards",
    icon: Sparkles,
    labelAr: "المكافآت والإحالات",
    labelEn: "Rewards and referrals",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "leads",
    href: "/settings/leads",
    icon: Users,
    labelAr: "الليدز",
    labelEn: "Leads",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "account",
    href: "/settings/account",
    icon: UserRound,
    labelAr: "الحساب",
    labelEn: "Account",
    workspaceOnly: true,
    section: "workspace",
  },
  {
    id: "support",
    href: "/support",
    icon: LifeBuoy,
    labelAr: "مركز الدعم",
    labelEn: "Support center",
    workspaceOnly: true,
    section: "help",
  },
  {
    id: "tv",
    href: "/tv",
    icon: Tv,
    labelAr: "ZOOKA-AI TV",
    labelEn: "ZOOKA-AI TV",
    workspaceOnly: true,
    section: "help",
  },
  {
    id: "social",
    href: "/social",
    icon: Share2,
    labelAr: "حساباتنا الرسمية",
    labelEn: "Official accounts",
    workspaceOnly: true,
    section: "help",
  },
];

export const workspaceCapabilities = workspaceNavigation.filter(
  (item) => item.capability && item.workspaceOnly
);

export function workspaceNavigationFor(
  isPlatformAdmin: boolean,
  role?: WorkspaceNavigationRole
): NavigationItem[] {
  return workspaceNavigation.filter(
    (item) =>
      item.workspaceOnly &&
      (!item.platformAdminOnly || isPlatformAdmin) &&
      (!item.workspaceAdminOnly || role === "owner" || role === "admin")
  );
}

export function isWorkspaceNavigationPath(pathname: string): boolean {
  return (
    pathname === "/" ||
    pathname === "/workspace" ||
    pathname.startsWith("/workspace/") ||
    pathname === "/settings" ||
    pathname.startsWith("/settings/") ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname.startsWith("/chat/") ||
    pathname === "/dashboard/studio"
  );
}

export function isStudioProviderNotReady(providers: unknown): boolean {
  return (
    Array.isArray(providers) &&
    providers.some(
      (provider) =>
        provider !== null &&
        typeof provider === "object" &&
        "provider" in provider &&
        provider.provider === "local-ffmpeg" &&
        "ready" in provider &&
        provider.ready === false
    )
  );
}
