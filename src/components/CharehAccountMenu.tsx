import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { BookOpen, LogIn, LogOut, UserRound } from "lucide-react";
import { ipc } from "@/ipc/types";
import { useDeepLink } from "@/contexts/DeepLinkContext";
import { showSuccess } from "@/lib/toast";
import { accountSections } from "./account-sections";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type AccountStatus = Awaited<ReturnType<typeof ipc.charehAccount.status>>;

export function CharehAccountMenu({
  side = "right",
}: {
  side?: "left" | "right";
}) {
  const cache = useQueryClient();
  const { lastDeepLink } = useDeepLink();
  const refreshVersion = useRef(0);
  const welcomed = useRef<number | null>(null);
  const pendingWelcome = useRef<number | undefined>(undefined);
  const billingAccount = useRef<string | null>(null);
  const navigate = useNavigate();
  const { t } = useTranslation("common");
  const [account, setAccount] = useState<AccountStatus | null>(null);
  const refresh = useCallback(
    (welcomeTimestamp?: number) => {
      if (welcomeTimestamp !== undefined)
        pendingWelcome.current = welcomeTimestamp;
      const version = ++refreshVersion.current;
      return ipc.charehAccount
        .status()
        .then((value) => {
          if (version !== refreshVersion.current) return;
          if (billingAccount.current !== value.userId) {
            const previousAccount = billingAccount.current;
            if (previousAccount) void navigate({ to: "/" });
            billingAccount.current = value.userId;
            const accountQueries = {
              predicate: (query) =>
                ["credit-", "managed-"].some((prefix) =>
                  String(query.queryKey[0]).startsWith(prefix),
                ),
            } satisfies Parameters<typeof cache.invalidateQueries>[0];
            // Keep the workspace mounted during initial sign-in. Clear the
            // previous user's data when switching accounts or signing out.
            if (previousAccount) void cache.resetQueries(accountQueries);
            else void cache.invalidateQueries(accountQueries);
          }
          setAccount(value);
          const pending = pendingWelcome.current;
          if (
            value.signedIn &&
            pending !== undefined &&
            welcomed.current !== pending
          ) {
            welcomed.current = pending;
            pendingWelcome.current = undefined;
            const name = value.name?.trim() || value.email?.trim();
            showSuccess(
              name ? `کاربر ${name}، خوش آمدید` : "به چاره خوش آمدید",
            );
          }
        })
        .catch(() => {
          if (version !== refreshVersion.current) return;
          setAccount({
            signedIn: false,
            userId: null,
            workspaceId: null,
            email: null,
            name: null,
            provider: null,
          });
        });
    },
    [cache, navigate],
  );

  useEffect(() => {
    const onFocus = () => void refresh();
    onFocus();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      ++refreshVersion.current;
    };
  }, [refresh]);

  useEffect(() => {
    if (lastDeepLink?.type === "chareh-account-auth-complete") {
      void refresh(lastDeepLink.timestamp);
    }
  }, [lastDeepLink, refresh]);

  const signIn = () => void ipc.charehAccount.startHostedLogin({});
  const signOut = () => void ipc.charehAccount.logout().then(() => refresh());
  const label = account?.signedIn
    ? account.name || account.email || "حساب کاربری"
    : "ورود به حساب";
  const triggerClassName =
    "desktop-account-trigger group/rail-button relative flex size-9 cursor-pointer items-center justify-center rounded-xl text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring";

  if (!account?.signedIn) {
    return (
      <button
        type="button"
        aria-label="ورود به حساب"
        title="ورود به حساب"
        className={triggerClassName}
        disabled={account === null}
        onClick={signIn}
      >
        <LogIn className="size-5" aria-hidden="true" />
      </button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={label}
        title={label}
        className={triggerClassName}
      >
        <UserRound className="size-5" aria-hidden="true" />
        {account?.signedIn && (
          <span className="desktop-account-status" aria-hidden="true" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side={side}
        sideOffset={12}
        align="end"
        dir="rtl"
        className="w-64 rounded-xl p-2"
      >
        <DropdownMenuLabel className="px-3 py-2 text-right">
          حساب کاربری
        </DropdownMenuLabel>
        {accountSections.map(({ id, title, icon: Icon }) => (
          <DropdownMenuItem
            key={id}
            className="gap-3 rounded-lg px-3 py-2.5"
            onClick={() =>
              void navigate({
                to: "/account/$section",
                params: { section: id },
              })
            }
          >
            <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
            {title}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <>
          <DropdownMenuLabel className="space-y-1 text-right">
            <p>وارد حساب شده‌اید</p>
            <p className="font-normal text-muted-foreground">{account.email}</p>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className="justify-end gap-2"
            onClick={() => void navigate({ to: "/managed-chats" })}
          >
            {t("sidebar.accountChats")} <BookOpen className="size-4" />
          </DropdownMenuItem>
          <DropdownMenuItem
            className="justify-end"
            onClick={() => void navigate({ to: "/managed-chats" })}
          >
            {t("aiCredits.title")}
          </DropdownMenuItem>
          <DropdownMenuItem className="justify-end gap-2" onClick={signOut}>
            خروج از حساب <LogOut className="size-4" />
          </DropdownMenuItem>
        </>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
