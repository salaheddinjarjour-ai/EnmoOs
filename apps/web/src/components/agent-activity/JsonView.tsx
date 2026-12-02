import { t } from "@/i18n";
import { cx } from "@/components/ui/cx";
import { UserText } from "@/components/ui/UserText";

/*
 * An agent's JSON as something a person reads: keys become labels ("platformCaptions" →
 * "platform captions"), text wraps, short lists sit inline and lists of objects are numbered.
 * Nothing is dropped; very deep values fall back to their JSON.
 */

const MAX_DEPTH = 6;

export function humanizeKey(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .toLowerCase();
}

function isPrimitive(value: unknown): value is string | number | boolean | null {
  return value === null || ["string", "number", "boolean"].includes(typeof value);
}

function Primitive({ value }: { value: string | number | boolean | null }) {
  if (value === null) return <span className="text-steel">—</span>;
  if (typeof value === "string") {
    return value === "" ? (
      <span className="text-steel">{t("(empty)")}</span>
    ) : (
      <UserText className="whitespace-pre-wrap text-paper/90">{value}</UserText>
    );
  }
  return <span className="font-mono text-[12px] text-paper">{String(value)}</span>;
}

function Value({ value, depth }: { value: unknown; depth: number }) {
  if (isPrimitive(value)) return <Primitive value={value} />;
  if (depth >= MAX_DEPTH) {
    return <code className="font-mono text-xs break-all text-steel">{JSON.stringify(value)}</code>;
  }
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="text-steel">{t("none")}</span>;
    const items: readonly unknown[] = value;
    if (items.every((entry) => isPrimitive(entry) && String(entry).length <= 40)) {
      return (
        <span className="flex flex-wrap gap-1.5">
          {(items as readonly (string | number | boolean | null)[]).map((entry, index) => (
            <span
              key={index}
              className="rounded-md border border-line bg-paper/[0.03] px-2 py-0.5 text-[13px] text-paper/85"
            >
              {entry === null ? "—" : <UserText>{String(entry)}</UserText>}
            </span>
          ))}
        </span>
      );
    }
    return (
      <ol className="flex flex-col gap-2">
        {items.map((entry, index) => (
          <li key={index} className="flex gap-3">
            <span className="w-5 shrink-0 pt-0.5 text-end font-mono text-xs text-steel">
              {index + 1}
            </span>
            <div
              className={cx(
                "min-w-0 flex-1",
                !isPrimitive(entry) && "rounded-lg border border-line bg-paper/[0.02] px-3 py-2.5",
              )}
            >
              <Value value={entry} depth={depth + 1} />
            </div>
          </li>
        ))}
      </ol>
    );
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length === 0) return <span className="text-steel">—</span>;
  return (
    <dl className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-[minmax(6rem,auto)_1fr]">
      {entries.map(([key, entry]) => (
        <div key={key} className="contents">
          <dt className="pt-0.5 font-mono text-xs text-steel">{humanizeKey(key)}</dt>
          <dd className="min-w-0 text-[14px] leading-relaxed">
            <Value value={entry} depth={depth + 1} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function JsonView({ value }: { value: unknown }) {
  return (
    <div className="rounded-lg border border-line bg-void/40 px-4 py-3.5">
      <Value value={value} depth={0} />
    </div>
  );
}
