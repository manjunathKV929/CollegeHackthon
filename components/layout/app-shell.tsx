"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Bell,
  Briefcase,
  Building2,
  Home,
  Layers,
  LogIn,
  Menu,
  ScrollText,
  Settings,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { Button } from "@/components/ui/button";

export interface NavItem {
  href: string;
  label: string;
  icon:
    | "home"
    | "building"
    | "login"
    | "settings"
    | "layers"
    | "users"
    | "audit"
    | "bell"
    | "briefcase";
}

const DEFAULT_NAV_ITEMS: NavItem[] = [
  { href: "/home", label: "Campus Home", icon: "home" },
  { href: "/onboarding", label: "College Access", icon: "building" },
  { href: "/login", label: "Account", icon: "login" },
];

const iconMap: Record<NavItem["icon"], React.ComponentType<{ className?: string }>> = {
  home: Home,
  building: Building2,
  login: LogIn,
  settings: Settings,
  layers: Layers,
  users: Users,
  audit: ScrollText,
  bell: Bell,
  briefcase: Briefcase,
};

export interface AppShellProps {
  children: React.ReactNode;
  navItems?: NavItem[];
  footerNote?: string;
}

export function AppShell({
  children,
  navItems = DEFAULT_NAV_ITEMS,
  footerNote = "College-scoped workspace",
}: AppShellProps): React.JSX.Element {
  const pathname = usePathname();
  const [openOnPath, setOpenOnPath] = React.useState<string | null>(null);
  const mobileMenuOpen = openOnPath === pathname;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      {/* Mobile Header */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-surface px-4 lg:hidden">
        <Link href="/" className="flex items-center gap-2 font-semibold text-foreground">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-primary text-xs font-bold text-primary-foreground">
            C
          </span>
          <span>CAMPUSLY</span>
        </Link>
        <Button
          variant="ghost"
          size="icon"
          aria-expanded={mobileMenuOpen}
          aria-controls="mobile-navigation"
          aria-label={mobileMenuOpen ? "Close navigation menu" : "Open navigation menu"}
          onClick={() => setOpenOnPath((prev) => (prev === pathname ? null : pathname))}
        >
          {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </Button>
      </header>

      {/* Mobile Drawer */}
      {mobileMenuOpen ? (
        <nav
          id="mobile-navigation"
          aria-label="Mobile navigation"
          className="border-b border-border bg-surface px-4 py-3 lg:hidden"
        >
          <ul className="space-y-1">
            {navItems.map((item) => {
              const Icon = iconMap[item.icon];
              const isActive = pathname === item.href;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setOpenOnPath(null)}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-primary text-primary-foreground"
                        : "text-foreground hover:bg-surface-muted"
                    )}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      ) : null}

      <div className="mx-auto flex max-w-7xl">
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 border-r border-border bg-surface lg:block">
          <div className="sticky top-0 flex h-screen flex-col justify-between p-4">
            <div className="space-y-6">
              <Link href="/" className="flex items-center gap-2.5 px-2 py-1">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">
                  C
                </span>
                <div>
                  <p className="text-sm font-semibold leading-none text-foreground">CAMPUSLY</p>
                  <p className="mt-1 text-xs text-muted-foreground">Campus Operating System</p>
                </div>
              </Link>

              <nav aria-label="Primary navigation">
                <ul className="space-y-1">
                  {navItems.map((item) => {
                    const Icon = iconMap[item.icon];
                    const isActive = pathname === item.href;
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={isActive ? "page" : undefined}
                          className={cn(
                            "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                            isActive
                              ? "bg-primary text-primary-foreground"
                              : "text-foreground hover:bg-surface-muted"
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </nav>
            </div>

            <div className="rounded-lg border border-border bg-surface-muted p-3 text-xs text-muted-foreground">
              <p className="font-medium text-foreground">CAMPUSLY</p>
              <p className="mt-0.5">{footerNote}</p>
            </div>
          </div>
        </aside>

        {/* Main Content */}
        <main id="main-content" className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <div className="mx-auto max-w-5xl">{children}</div>
        </main>
      </div>
    </div>
  );
}
