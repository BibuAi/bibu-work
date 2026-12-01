"use client";

import { useParams } from "next/navigation";
import { SettingsPage } from "@/components/Settings";

export default function Settings() {
  const params = useParams<{ tab?: string[] }>();
  return <SettingsPage tab={params.tab?.[0] ?? "general"} />;
}
