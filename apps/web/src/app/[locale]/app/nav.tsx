"use client";

import type { Permission } from "@vetsync/shared";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { MessageKey } from "@/i18n/messages";
import { label } from "@/i18n/messages";
import { useWorkspace } from "./workspace";

const LINKS: Array<{ path: string; key: MessageKey; permission?: Permission }> = [
  { path: "", key: "navDashboard" },
  { path: "clients", key: "navClients" },
  { path: "patients", key: "navPatients" },
  { path: "calendar", key: "navCalendar" },
  { path: "vaccinations", key: "navVaccinations" },
  { path: "invoices", key: "navInvoices" },
  { path: "inventory", key: "navInventory" },
  { path: "notifications", key: "navNotifications", permission: "notify" },
  { path: "reports", key: "navReports", permission: "reports" },
  { path: "staff", key: "navStaff" },
];

export function WorkspaceChrome({ children }: { children: React.ReactNode }) {
  const { locale, user, can, tr } = useWorkspace();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const base = `/${locale}/app`;

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  async function signOut() {
    await fetch("/v1/auth/logout", { method: "POST", credentials: "include" }).catch(() => undefined);
    window.location.href = `/${locale}/login`;
  }

  const other = locale === "uk" ? "en" : "uk";
  const switchHref = pathname.replace(new RegExp(`^/${locale}`), `/${other}`);

  return (
    <div className="workspace">
      <a className="skip-link" href="#main">
        {tr("skipToContent")}
      </a>
      <header className="workspace-header no-print">
        <div className="workspace-brand-group">
          <button
            type="button"
            className="icon-button nav-toggle"
            aria-expanded={open}
            aria-controls="workspace-nav"
            aria-label={open ? tr("closeMenu") : tr("menu")}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "×" : "☰"}
          </button>
          <Link className="workspace-brand" href={base}>
            {tr("product")}
          </Link>
        </div>
        <div className="workspace-header-actions">
          <span className="workspace-user-chip">
            <strong>{user.name}</strong>
            <span className="workspace-badge">{label(locale, "role", user.role)}</span>
          </span>
          <Link className="btn btn-secondary btn-sm" href={switchHref} hrefLang={other}>
            {other.toUpperCase()}
          </Link>
          <button type="button" className="btn btn-secondary btn-sm" onClick={signOut}>
            {tr("signOut")}
          </button>
        </div>
      </header>
      <div className="workspace-body">
        <nav id="workspace-nav" className={`workspace-nav no-print${open ? " workspace-nav-open" : ""}`} aria-label={tr("menu")}>
          {LINKS.filter((link) => !link.permission || can(link.permission)).map((link) => {
            const href = link.path ? `${base}/${link.path}` : base;
            const active = link.path ? pathname === href || pathname.startsWith(`${href}/`) : pathname === base;
            return (
              <Link key={link.key} href={href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
                {tr(link.key)}
              </Link>
            );
          })}
        </nav>
        {open ? <button type="button" className="nav-backdrop" aria-label={tr("closeMenu")} onClick={() => setOpen(false)} /> : null}
        <main id="main" className="workspace-main" tabIndex={-1}>
          {children}
        </main>
      </div>
    </div>
  );
}
