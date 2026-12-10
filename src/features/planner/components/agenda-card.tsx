import Link from "next/link";
import { Check, Ellipsis, Minus, ShieldCheck } from "lucide-react";
import * as Menu from "@radix-ui/react-dropdown-menu";
import { Button } from "@/components/ui/button";
import menu from "@/components/ui/dropdown-menu.module.css";
import type { CalendarPlacement } from "./day-calendar";
import { StreakBadge } from "./routine-panels";
import styles from "./planner.module.css";

export type AgendaOption =
  | "Move"
  | "Skip"
  | "Excuse this time"
  | "Edit recorded time"
  | "Delete…";
export type CardAction = { label: string; run(): void };

export function AgendaCard({
  id,
  title,
  href,
  time,
  calendar,
  mobile = false,
  conflicts = [],
  detail,
  kind,
  status,
  active,
  streak,
  progress,
  primary,
  actions,
  chooseAction,
  busy,
}: {
  id: string;
  title: string;
  href?: string;
  time: string | null;
  calendar?: CalendarPlacement;
  mobile?: boolean;
  conflicts?: string[];
  detail: string;
  kind: string;
  status: "done" | "open" | "skipped" | "excused";
  active: boolean;
  streak?: number;
  progress?: React.ReactNode;
  primary?: CardAction;
  actions: AgendaOption[];
  chooseAction(action: AgendaOption): void;
  busy: boolean;
}) {
  const mark = (
    <span className={styles.mark} aria-hidden="true">
      {status === "done" ? (
        <Check size={16} />
      ) : status === "skipped" ? (
        <Minus size={14} />
      ) : status === "excused" ? (
        <ShieldCheck size={15} />
      ) : null}
    </span>
  );
  const [startTime, endTime] = time?.split("–") ?? [];
  const heading = (
    <h3
      id={`planner-entry-${id}${calendar ? "-calendar" : mobile ? "-mobile" : ""}`}
      data-entry-focus={`planner-entry-${id}`}
      tabIndex={-1}
      title={time ? `${title} · ${time}` : title}
    >
      {href ? <Link href={href}>{title}</Link> : title}
    </h3>
  );
  const kindBadge = (
    <span className={styles.kind} data-routine={kind === "Routine"}>
      {kind}
    </span>
  );
  const optionsMenu =
    actions.length > 0 ? (
      <Menu.Root>
        <Menu.Trigger asChild>
          <Button
            size="icon"
            variant="ghost"
            className={calendar ? styles.calendarMenu : undefined}
            disabled={busy}
            aria-label={"Options for " + title}
          >
            <Ellipsis size={18} />
          </Button>
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Content
            align="end"
            sideOffset={4}
            collisionPadding={8}
            className={menu["dropdown-content"]}
          >
            {actions.map((action) => (
              <Menu.Item
                className={`${menu["dropdown-item"]} ${action === "Delete…" ? menu.destructive : ""}`}
                key={action}
                onSelect={() => chooseAction(action)}
              >
                {action}
              </Menu.Item>
            ))}
          </Menu.Content>
        </Menu.Portal>
      </Menu.Root>
    ) : null;
  return (
    <li
      className={styles.agendaRow}
      data-timed={!!time}
      data-status={status}
      data-calendar={!!calendar}
      data-compact={calendar?.compact}
      data-tiny={calendar ? calendar.height < 38 : false}
      style={
        calendar
          ? {
              top: calendar.top,
              height: calendar.height,
              left:
                calendar.lanes > 1
                  ? `max(calc(${(calendar.lane / calendar.lanes) * 100}% + 2px), ${calendar.lane * calendar.minLaneWidth + 2}px)`
                  : "2px",
              width:
                calendar.lanes > 1
                  ? `max(calc(${100 / calendar.lanes}% - 4px), ${calendar.minLaneWidth - 4}px)`
                  : "calc(100% - 4px)",
            }
          : undefined
      }
    >
      {time && (
        <time className={styles.blockTime}>
          <span>{startTime}</span>
          <span>{endTime}</span>
        </time>
      )}
      <div
        className={styles.agendaCard}
        data-active={active}
        data-kind={kind.toLowerCase()}
        data-calendar={!!calendar}
        data-interactive={!!primary}
      >
        {calendar && time && (
          <time className={styles.calendarTime}>{time}</time>
        )}
        {primary ? (
          <Button
            size="icon"
            variant="ghost"
            className={calendar ? styles.calendarPrimary : undefined}
            disabled={busy}
            aria-label={primary.label + " · " + title}
            title={primary.label}
            onClick={primary.run}
          >
            {mark}
          </Button>
        ) : null}
        <div className={styles.blockText}>
          {calendar ? (
            <div className={styles.calendarHeading}>
              {heading}
              {kindBadge}
              {optionsMenu}
            </div>
          ) : (
            heading
          )}
          <p>{detail}</p>
          {streak !== undefined && !calendar && (
            <StreakBadge current={streak} />
          )}
          {conflicts.length > 0 && (
            <p className={styles.overlapNote} role="note">
              <span aria-hidden="true">↔</span>
              Overlaps {conflicts.join(", ")}
            </p>
          )}
          {progress}
        </div>
        {!calendar && kindBadge}
        {!calendar && optionsMenu}
      </div>
    </li>
  );
}
