"use client";

import { can as canDo, type AuthUser, type Locale, type Permission } from "@vetsync/shared";
import { createContext, useCallback, useContext, useMemo, type ReactNode } from "react";
import { ConfirmProvider, ToastProvider, useToast } from "@/components/ui";
import { errorText, t, type MessageKey } from "@/i18n/messages";
import { errorCode } from "@/lib/client-api";

type Workspace = {
  locale: Locale;
  user: AuthUser;
  can: (permission: Permission) => boolean;
  tr: (key: MessageKey, vars?: Record<string, string | number>) => string;
};

const WorkspaceContext = createContext<Workspace | undefined>(undefined);

export function WorkspaceProvider({ user, locale, children }: { user: AuthUser; locale: Locale; children: ReactNode }) {
  const value = useMemo<Workspace>(
    () => ({
      locale,
      user,
      can: (permission) => canDo(user.role, permission),
      tr: (key, vars) => t(locale, key, vars),
    }),
    [locale, user],
  );
  return (
    <WorkspaceContext.Provider value={value}>
      <ToastProvider locale={locale}>
        <ConfirmProvider locale={locale}>{children}</ConfirmProvider>
      </ToastProvider>
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace(): Workspace {
  const value = useContext(WorkspaceContext);
  if (!value) {
    throw new Error("useWorkspace must be used inside WorkspaceProvider");
  }
  return value;
}

/**
 * Runs a mutation, shows a success toast or the translated API error, and reports success.
 */
export function useAction(): (action: () => Promise<unknown>, success?: MessageKey) => Promise<boolean> {
  const { locale } = useWorkspace();
  const toast = useToast();
  return useCallback(
    async (action, success) => {
      try {
        await action();
        if (success) {
          toast("success", t(locale, success));
        }
        return true;
      } catch (error) {
        toast("error", errorText(locale, errorCode(error)));
        return false;
      }
    },
    [locale, toast],
  );
}
