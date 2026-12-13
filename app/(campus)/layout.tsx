import { AppShell, type NavItem } from "@/components/layout/app-shell";

const CAMPUS_NAV_ITEMS: NavItem[] = [
  { href: "/home", label: "Campus Home", icon: "home" },
  { href: "/clubs", label: "Clubs", icon: "users" },
  { href: "/events", label: "Events", icon: "layers" },
  { href: "/opportunities", label: "Opportunities", icon: "briefcase" },
  { href: "/people", label: "People", icon: "users" },
  { href: "/notifications", label: "Notifications", icon: "bell" },
  { href: "/teams", label: "Team Finder", icon: "users" },
  { href: "/transcript", label: "Transcript", icon: "audit" },
  { href: "/profile", label: "Profile", icon: "settings" },
  { href: "/settings", label: "Privacy", icon: "audit" },
];

export default function CampusLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>): React.JSX.Element {
  return <AppShell navItems={CAMPUS_NAV_ITEMS}>{children}</AppShell>;
}
