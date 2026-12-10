"use client";

import { intlLocale, rich, t, tPlural } from "@/i18n";
import { Role, type PasswordResetState, type UserDto } from "@enmo/shared";
import { ROLE_LABEL } from "@/i18n/shared";
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { FormAlert } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { RelativeTime } from "@/components/ui/time";
import { WhatsAppNumberField } from "@/components/whatsapp/WhatsAppNumberField";
import { useToast } from "@/components/ui/Toast";
import { useCancelPasswordReset, usePasswordResets } from "@/hooks/usePasswordReset";
import { useUpdateUser, useUsers } from "@/hooks/useTeam";
import { errorMessage } from "@/lib/api";
import { useSession } from "@/lib/auth";
import { ClientAccessDialog } from "./ClientAccessDialog";
import { PasswordResetDialog } from "./PasswordResetDialog";
import { ROW_CLASS, TABLE_CLASS, TBODY_CLASS, TableSection, Td, Th, THEAD_CLASS } from "./Table";

const ROLE_OPTIONS = Role.options.map((role) => ({ value: role, label: ROLE_LABEL[role] }));

export function UsersTable() {
  const { user: me } = useSession();
  const users = useUsers();
  const resets = usePasswordResets({ enabled: true });

  return (
    <TableSection
      title={t("Members")}
      description={t(
        "Deactivating someone ends their sessions at once. The last active admin can't be demoted or deactivated. Someone who forgot their password gets a one-time link from Reset password.",
      )}
    >
      {users.isError ? (
        <div className="flex flex-col items-start gap-3 p-5">
          <FormAlert>{errorMessage(users.error)}</FormAlert>
          <Button size="sm" onClick={() => void users.refetch()}>
            {t("Try again")}
          </Button>
        </div>
      ) : (
        <table className={TABLE_CLASS}>
          <caption className="sr-only">{t("Team members")}</caption>
          <thead className={THEAD_CLASS}>
            <tr>
              <Th>{t("Member")}</Th>
              <Th className="w-44">{t("Role")}</Th>
              <Th>{t("Client projects")}</Th>
              <Th className="w-48">{t("WhatsApp")}</Th>
              <Th>{t("Status")}</Th>
              <Th>{t("Last sign-in")}</Th>
              <Th className="text-end">
                <span className="sr-only">{t("Actions")}</span>
              </Th>
            </tr>
          </thead>
          <tbody className={TBODY_CLASS}>
            {users.data
              ? users.data.map((user) => (
                  <UserRow
                    key={user.id}
                    user={user}
                    isSelf={user.id === me.id}
                    reset={resets.data?.find((state) => state.userId === user.id) ?? null}
                  />
                ))
              : Array.from({ length: 3 }, (_, index) => (
                  <tr key={index} className={ROW_CLASS}>
                    <Td colSpan={7}>
                      <Skeleton className="h-8 w-full" />
                    </Td>
                  </tr>
                ))}
          </tbody>
        </table>
      )}
    </TableSection>
  );
}

function UserRow({
  user,
  isSelf,
  reset,
}: {
  user: UserDto;
  isSelf: boolean;
  /** The person asked for a reset link, or has one that still works. */
  reset: PasswordResetState | null;
}) {
  const toast = useToast();
  const update = useUpdateUser();
  const [confirmingDeactivate, setConfirmingDeactivate] = useState(false);
  const [resettingPassword, setResettingPassword] = useState(false);
  const [choosingProjects, setChoosingProjects] = useState(false);

  // Show the chosen role while the PATCH is in flight instead of snapping back.
  const pendingRole = update.isPending ? update.variables.changes.role : undefined;

  function changeRole(role: Role) {
    update.mutate(
      { userId: user.id, changes: { role } },
      {
        onSuccess: (updated) =>
          toast.success(
            t("{name} is now {role}", { name: updated.name, role: ROLE_LABEL[updated.role] }),
          ),
        onError: (error) => toast.error(t("Role not changed"), errorMessage(error)),
      },
    );
  }

  function setActive(isActive: boolean) {
    update.mutate(
      { userId: user.id, changes: { isActive } },
      {
        onSuccess: (updated) => {
          setConfirmingDeactivate(false);
          toast.success(
            updated.isActive
              ? t("{name} can sign in again", { name: updated.name })
              : t("{name} deactivated", { name: updated.name }),
          );
        },
        onError: (error) => {
          if (!isActive) return; // the confirm dialog shows it
          toast.error(t("Couldn't reactivate"), errorMessage(error));
        },
      },
    );
  }

  return (
    <tr className={ROW_CLASS}>
      <Td>
        <div className="flex flex-col">
          <span className="flex items-center gap-2 text-paper">
            <span dir="auto">{user.name}</span>
            {isSelf ? <Badge tone="muted">{t("You")}</Badge> : null}
          </span>
          <span className="tabular-nums text-xs text-steel">{user.email}</span>
          {reset ? <ResetLine user={user} reset={reset} /> : null}
        </div>
      </Td>
      <Td label={t("Role")}>
        <Select
          label={t("Role for {user}", { user: user.name })}
          labelHidden
          value={pendingRole ?? user.role}
          options={ROLE_OPTIONS}
          disabled={isSelf || !user.isActive || update.isPending}
          onChange={(event) => changeRole(Role.parse(event.target.value))}
          selectClassName="h-9"
          title={isSelf ? t("You can't change your own role") : undefined}
        />
      </Td>
      <Td label={t("Client projects")}>
        {user.role === "EDITOR" ? (
          <>
            <Button
              size="sm"
              variant="ghost"
              className="-ms-3"
              onClick={() => setChoosingProjects(true)}
            >
              {/* Heard first, and the words on the button stay part of its name. */}
              <span className="sr-only">
                {t("Client projects for {user}", { user: user.name })}:{" "}
              </span>
              {user.clientAccess === "ALL"
                ? t("All projects")
                : tPlural(user.clientIds.length, {
                    one: "Their own · {count} project",
                    other: "Their own · {count} projects",
                  })}
            </Button>
            <ClientAccessDialog
              user={user}
              open={choosingProjects}
              onClose={() => setChoosingProjects(false)}
            />
          </>
        ) : (
          <span className="text-xs text-steel">
            {t("All, as {role}", { role: ROLE_LABEL[user.role] })}
          </span>
        )}
      </Td>
      <Td label={t("WhatsApp")}>
        <WhatsAppNumberField
          userId={user.id}
          owner={user.name}
          phone={user.phone}
          label={t("WhatsApp number for {user}", { user: user.name })}
          labelHidden
          // An example number in every empty row would read as everyone's number.
          placeholder={t("Add a number")}
        />
      </Td>
      <Td label={t("Status")}>
        {user.isActive ? (
          <Badge tone="neutral" dot>
            {t("Active")}
          </Badge>
        ) : (
          <Badge tone="muted">{t("Deactivated")}</Badge>
        )}
      </Td>
      <Td label={t("Last sign-in")} className="tabular-nums text-xs text-steel">
        {user.lastLoginAt ? <RelativeTime iso={user.lastLoginAt} /> : t("Never")}
      </Td>
      {/* Your own row has no action: on a phone its empty cell would leave a gap in the card. */}
      <Td className={`text-end max-sm:justify-end${isSelf ? " max-sm:hidden!" : ""}`}>
        {isSelf ? null : user.isActive ? (
          <span className="inline-flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant={reset?.requestedAt ? "primary" : "secondary"}
              aria-label={t("Reset password for {user}", { user: user.name })}
              onClick={() => setResettingPassword(true)}
            >
              {t("Reset password")}
            </Button>
            <Button
              size="sm"
              variant="danger"
              aria-label={t("Deactivate {user}", { user: user.name })}
              onClick={() => setConfirmingDeactivate(true)}
            >
              {t("Deactivate")}
            </Button>
          </span>
        ) : (
          <Button
            size="sm"
            aria-label={t("Reactivate {user}", { user: user.name })}
            loading={update.isPending}
            onClick={() => setActive(true)}
          >
            {t("Reactivate")}
          </Button>
        )}
        <PasswordResetDialog
          user={user}
          open={resettingPassword}
          onClose={() => setResettingPassword(false)}
        />
        <ConfirmDialog
          open={confirmingDeactivate}
          onClose={() => setConfirmingDeactivate(false)}
          title={t("Deactivate {user}?", { user: user.name })}
          description={t(
            "They are signed out everywhere immediately and can't sign in until reactivated. Their work stays.",
          )}
          confirmLabel={t("Deactivate")}
          pending={update.isPending}
          error={
            update.isError && update.variables.changes.isActive === false
              ? errorMessage(update.error)
              : null
          }
          onConfirm={() => setActive(false)}
        />
      </Td>
    </tr>
  );
}

/**
 * Under the person's email: that they asked for a link, or that theirs still works, with the way to
 * put it aside (a request nobody meant, a link sent to the wrong chat).
 */
function ResetLine({ user, reset }: { user: UserDto; reset: PasswordResetState }) {
  const toast = useToast();
  const cancel = useCancelPasswordReset(user.id);
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      {reset.requestedAt ? (
        <Badge tone="warning">
          <span>
            {rich("Forgot their password · {time}", {
              time: <RelativeTime iso={reset.requestedAt} />,
            })}
          </span>
        </Badge>
      ) : reset.link ? (
        <Badge tone="positive">
          <span>
            {t("Reset link works until {time}", { time: clockTime(reset.link.expiresAt) })}
          </span>
        </Badge>
      ) : null}
      <button
        type="button"
        disabled={cancel.isPending}
        aria-label={
          reset.link
            ? t("Cancel the reset link for {user}", { user: user.name })
            : t("Dismiss the request of {user}", { user: user.name })
        }
        onClick={() =>
          cancel.mutate(undefined, {
            onSuccess: () =>
              toast.success(reset.link ? t("Link cancelled") : t("Request dismissed")),
            onError: (error) => toast.error(t("That didn't work"), errorMessage(error)),
          })
        }
        className="text-steel underline underline-offset-4 hover:text-paper disabled:opacity-50 pointer-coarse:min-h-10"
      >
        {reset.link ? t("Cancel link") : t("Dismiss")}
      </button>
    </span>
  );
}

const CLOCK = new Intl.DateTimeFormat(intlLocale("en-GB"), { hour: "2-digit", minute: "2-digit" });

/** "14:30", on the admin's own clock. */
const clockTime = (iso: string) => CLOCK.format(new Date(iso));
