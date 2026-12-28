"use client";

import * as React from "react";

import Link from "next/link";

import { useShallow } from "zustand/react/shallow";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { APP_CONFIG } from "@/config/app-config";
import { useCurrentUser } from "@/hooks/use-current-user";
import { sidebarItems } from "@/navigation/sidebar/sidebar-items";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

import { NavMain } from "./nav-main";
import { NavUser } from "./nav-user";
import { SidebarSupportCard } from "./sidebar-support-card";

const IP_PROVIDERS = [
  {
    url: "https://ipinfo.io/json",
    parse: (d: Record<string, string>) => ({ ip: d.ip, country: d.country, city: d.city || d.region || "?" }),
  },
  {
    url: "https://ipapi.co/json/",
    parse: (d: Record<string, string>) => ({ ip: d.ip, country: d.country_code, city: d.city || d.region || "?" }),
  },
  {
    url: "https://ipwho.is/",
    parse: (d: Record<string, string>) => ({ ip: d.ip, country: d.country_code, city: d.city || d.region || "?" }),
  },
];

function useIpInfo(intervalMs = 10 * 60 * 1000) {
  const [info, setInfo] = React.useState<{ ip: string; country: string; city: string } | null>(null);

  React.useEffect(() => {
    let alive = true;
    const check = async () => {
      for (const p of IP_PROVIDERS) {
        try {
          const res = await fetch(p.url, { signal: AbortSignal.timeout(8000) });
          if (!res.ok) continue;
          const data = await res.json();
          const result = p.parse(data);
          if (result.ip && alive) {
            setInfo(result);
            return;
          }
        } catch {
          /* try next */
        }
      }
    };
    void check();
    const t = setInterval(check, intervalMs);
    return () => { alive = false; clearInterval(t); };
  }, [intervalMs]);

  return info;
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
  const currentUser = useCurrentUser();
  const ipInfo = useIpInfo();
  const { sidebarVariant, sidebarCollapsible, isSynced } = usePreferencesStore(
    useShallow((s) => ({
      sidebarVariant: s.sidebarVariant,
      sidebarCollapsible: s.sidebarCollapsible,
      isSynced: s.isSynced,
    })),
  );

  const variant = isSynced ? sidebarVariant : props.variant;
  const collapsible = isSynced ? sidebarCollapsible : props.collapsible;

  return (
    <Sidebar {...props} variant={variant} collapsible={collapsible}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild className="h-auto py-2">
              <Link prefetch={false} href="/function/tasks" className="flex items-center gap-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/logo.png" alt="ARTEX" width={40} height={40} className="shrink-0" />
                <div className="flex flex-col items-center flex-1 min-w-0">
                  <span className="font-semibold text-base">{APP_CONFIG.name}</span>
                  {ipInfo && (
                    <span className="truncate w-full text-center font-mono text-[10px] text-muted-foreground">
                      {ipInfo.ip} | {ipInfo.country} | {ipInfo.city}
                    </span>
                  )}
                </div>
              </Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <NavMain items={sidebarItems} />
        {/* <NavDocuments items={data.documents} /> */}
        {/* <NavSecondary items={data.navSecondary} className="mt-auto" /> */}
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={currentUser} />
      </SidebarFooter>
    </Sidebar>
  );
}
