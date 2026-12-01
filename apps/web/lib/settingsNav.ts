import type { IconName } from "./icons";

// The sections of the settings page. The normal sidebar shows them while /settings is open.
export const SETTINGS_NAV: Array<{ name: string; items: Array<{ id: string; title: string; icon: IconName }> }> = [
  {
    name: "Konto",
    items: [
      { id: "general", title: "Allgemein", icon: "home" },
      { id: "passkeys", title: "Passkeys", icon: "fingerprint" },
    ],
  },
  {
    name: "Agent",
    items: [
      { id: "model", title: "Modell", icon: "sparkles" },
      { id: "policy", title: "Freigaben", icon: "shield" },
      { id: "vault", title: "Tresor", icon: "eyeOff" },
      { id: "notif", title: "Benachrichtigungen", icon: "bell" },
    ],
  },
  {
    name: "App",
    items: [
      { id: "look", title: "Darstellung", icon: "canvas" },
      { id: "keys", title: "Tastenkürzel", icon: "keys" },
      { id: "api", title: "API und Kalender", icon: "link" },
    ],
  },
];

const ALIASES: Record<string, string> = { side: "look" };

/** The settings section a path like /settings/look belongs to. */
export function settingsSection(tab: string | undefined): string {
  const id = ALIASES[tab ?? ""] ?? tab ?? "general";
  return SETTINGS_NAV.some((g) => g.items.some((i) => i.id === id)) ? id : "general";
}
