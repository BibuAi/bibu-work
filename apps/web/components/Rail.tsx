"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { post } from "@/lib/api";
import { initials } from "@/lib/format";
import type { IconName } from "@/lib/icons";
import { useApp } from "./AppContext";
import { BrandMark } from "./BrandMark";
import { Icon } from "./Icon";
import { Menu } from "./ui";

// The narrow bar on the far left: the app's sections as icons, settings and the account at the
// bottom. The chat list next to it can be closed, this bar stays.

const TOP: Array<{ href: string; icon: IconName; label: string }> = [
  { href: "/", icon: "chat", label: "Chats" },
  { href: "/workflows", icon: "flow", label: "Workflows" },
  { href: "/automations", icon: "clock", label: "Automatisierungen" },
  { href: "/extensions", icon: "plug", label: "Erweiterungen" },
  { href: "/memory", icon: "brain", label: "Memory" },
  { href: "/usage", icon: "chart", label: "Nutzung" },
  { href: "/monitor", icon: "monitor", label: "Monitor" },
];

function isOn(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/" || pathname.startsWith("/t/") || pathname.startsWith("/p/");
  return pathname.startsWith(href);
}

export function Rail() {
  const { me, setSideOpen, sideOpen } = useApp();
  const pathname = usePathname();
  const router = useRouter();

  const go = (href: string) => {
    // The chat list belongs to "Chats": tapping it again opens or closes the list.
    if (href === "/" && isOn(pathname, "/")) return setSideOpen(!sideOpen);
    router.push(href);
    if (href === "/") setSideOpen(true);
    if (typeof window !== "undefined" && window.innerWidth < 861) setSideOpen(false);
  };

  const logout = async () => {
    await post("/auth/sign-out", {});
    location.href = "/login";
  };

  return (
    <nav className="rail" aria-label="Bereiche">
      <Link className="rail-brand" href="/" aria-label="BibuWork" title="BibuWork">
        <BrandMark size={26} />
      </Link>
      <div className="rail-group">
        {TOP.map((i) => (
          <button key={i.href} className={`rail-btn${isOn(pathname, i.href) ? " on" : ""}`} onClick={() => go(i.href)} aria-label={i.label} aria-current={isOn(pathname, i.href) ? "page" : undefined} data-tip={i.label}>
            <Icon name={i.icon} />
          </button>
        ))}
      </div>
      <span className="spacer" />
      <div className="rail-group">
        {me?.user.role === "admin" && (
          <button className={`rail-btn${pathname.startsWith("/admin") ? " on" : ""}`} onClick={() => go("/admin")} aria-label="Admin" data-tip="Admin">
            <Icon name="shield" />
          </button>
        )}
        <button className={`rail-btn${pathname.startsWith("/settings") ? " on" : ""}`} onClick={() => go("/settings")} aria-label="Einstellungen" data-tip="Einstellungen">
          <Icon name="gear" />
        </button>
        <Menu
          dir="up"
          align="left"
          className="rail-account"
          items={[
            { heading: me ? `${me.user.name} · ${me.user.email}` : "Konto" },
            { label: "Einstellungen", icon: "gear", onClick: () => go("/settings") },
            { sep: true },
            { label: "Abmelden", icon: "logout", danger: true, onClick: () => void logout() },
          ]}
          trigger={({ onClick, open }) => (
            <button className="rail-me" onClick={onClick} aria-haspopup="menu" aria-expanded={open} aria-label="Konto" data-tip={me?.user.name ?? "Konto"}>
              <span className="avatar">{initials(me?.user.name ?? "")}</span>
            </button>
          )}
        />
      </div>
    </nav>
  );
}
