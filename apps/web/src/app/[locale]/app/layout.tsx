import { isLocale } from "@vetsync/shared";
import type { ReactNode } from "react";
import { notFound, redirect } from "next/navigation";
import { currentUser } from "@/lib/api";
import { WorkspaceChrome } from "./nav";
import { WorkspaceProvider } from "./workspace";

/** Every workspace page depends on the session cookie. */
export const dynamic = "force-dynamic";

export default async function AppLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!isLocale(locale)) {
    notFound();
  }
  const user = await currentUser();
  if (!user) {
    redirect(`/${locale}/login`);
  }
  return (
    <WorkspaceProvider user={user} locale={locale}>
      <WorkspaceChrome>{children}</WorkspaceChrome>
    </WorkspaceProvider>
  );
}
