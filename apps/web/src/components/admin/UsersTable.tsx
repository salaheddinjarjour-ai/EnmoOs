"use client";

import { Role, ROLE_LABEL, type PasswordResetState, type UserDto } from "@enmo/shared";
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
import { PasswordResetDialog } from "./PasswordResetDialog";
import { ROW_CLASS, TABLE_CLASS, TBODY_CLASS, TableSection, Td, Th, THEAD_CLASS } from "./Table";

const ROLE_OPTIONS = Role.options.map((role) => ({ value: role, label: ROLE_LABEL[role] }));

export function UsersTable() {
  const { user: me } = useSession();
  const users = useUsers();
  const resets = usePasswordResets({ enabled: true });

  return (
    <TableSection
      title="Members"
      description="Deactivating someone ends their sessions at once. The last active admin can't be demoted or deactivated. Someone who forgot their password gets a one-time link from Reset password."
    >
      {users.isError ? (
        <div className="flex flex-col items-start gap-3 p-5">
          <FormAlert>{errorMessage(users.error)}</FormAlert>
          <Button size="sm" onClick={() => void users.refetch()}>
            Try again
          </Button>
        </div>
      ) : (
        <table className={TABLE_CLASS}>
          <caption className="sr-only">Team members</caption>
          <thead className={THEAD_CLASS}>
            <tr>
              <Th>Member</Th>
              <Th className="w-44">Role</Th>
              <Th className="w-48">WhatsApp</Th>
              <Th>Status</Th>
              <Th>Last sign-in</Th>
              <Th className="text-right">
                <span className="sr-only">Actions</span>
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
                    <Td colSpan={6}>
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

  // Show the chosen role while the PATCH is in flight instead of snapping back.
  const pendingRole = update.isPending ? update.variables.changes.role : undefined;

  function changeRole(role: Role) {
    update.mutate(
      { userId: user.id, changes: { role } },
      {
        onSuccess: (updated) => toast.success(`${updated.name} is now ${ROLE_LABEL[updated.role]}`),
        onError: (error) => toast.error("Role not changed", errorMessage(error)),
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
            updated.isActive ? `${updated.name} can sign in again` : `${updated.name} deactivated`,
          );
        },
        onError: (error) => {
          if (!isActive) return; // the confirm dialog shows it
          toast.error("Couldn't reactivate", errorMessage(error));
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
            {isSelf ? <Badge tone="muted">You</Badge> : null}
          </span>
          <span className="tabular-nums text-xs text-steel">{user.email}</span>
          {reset ? <ResetLine user={user} reset={reset} /> : null}
        </div>
      </Td>
      <Td label="Role">
        <Select
          label={`Role for ${user.name}`}
          labelHidden
          value={pendingRole ?? user.role}
          options={ROLE_OPTIONS}
          disabled={isSelf || !user.isActive || update.isPending}
          onChange={(event) => changeRole(Role.parse(event.target.value))}
          selectClassName="h-9"
          title={isSelf ? "You can't change your own role" : undefined}
        />
      </Td>
      <Td label="WhatsApp">
        <WhatsAppNumberField
          userId={user.id}
          whose={`${user.name}'s`}
          phone={user.phone}
          label={`WhatsApp number for ${user.name}`}
          labelHidden
          // An example number in every empty row would read as everyone's number.
          placeholder="Add a number"
        />
      </Td>
      <Td label="Status">
        {user.isActive ? (
          <Badge tone="neutral" dot>
            Active
          </Badge>
        ) : (
          <Badge tone="muted">Deactivated</Badge>
        )}
      </Td>
      <Td label="Last sign-in" className="tabular-nums text-xs text-steel">
        {user.lastLoginAt ? <RelativeTime iso={user.lastLoginAt} /> : "Never"}
      </Td>
      {/* Your own row has no action: on a phone its empty cell would leave a gap in the card. */}
      <Td className={`text-right max-sm:justify-end${isSelf ? " max-sm:hidden!" : ""}`}>
        {isSelf ? null : user.isActive ? (
          <span className="inline-flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              variant={reset?.requestedAt ? "primary" : "secondary"}
              aria-label={`Reset password for ${user.name}`}
              onClick={() => setResettingPassword(true)}
            >
              Reset password
            </Button>
            <Button
              size="sm"
              variant="danger"
              aria-label={`Deactivate ${user.name}`}
              onClick={() => setConfirmingDeactivate(true)}
            >
              Deactivate
            </Button>
          </span>
        ) : (
          <Button
            size="sm"
            aria-label={`Reactivate ${user.name}`}
            loading={update.isPending}
            onClick={() => setActive(true)}
          >
            Reactivate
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
          title={`Deactivate ${user.name}?`}
          description="They are signed out everywhere immediately and can't sign in until reactivated. Their work stays."
          confirmLabel="Deactivate"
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
            Forgot their password · <RelativeTime iso={reset.requestedAt} />
          </span>
        </Badge>
      ) : reset.link ? (
        <Badge tone="positive">
          <span>Reset link works until {clockTime(reset.link.expiresAt)}</span>
        </Badge>
      ) : null}
      <button
        type="button"
        disabled={cancel.isPending}
        aria-label={
          reset.link
            ? `Cancel the reset link for ${user.name}`
            : `Dismiss the request of ${user.name}`
        }
        onClick={() =>
          cancel.mutate(undefined, {
            onSuccess: () => toast.success(reset.link ? "Link cancelled" : "Request dismissed"),
            onError: (error) => toast.error("That didn't work", errorMessage(error)),
          })
        }
        className="text-steel underline underline-offset-4 hover:text-paper disabled:opacity-50 pointer-coarse:min-h-10"
      >
        {reset.link ? "Cancel link" : "Dismiss"}
      </button>
    </span>
  );
}

const CLOCK = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

/** "14:30", on the admin's own clock. */
const clockTime = (iso: string) => CLOCK.format(new Date(iso));
