"use client";

import { Button } from "./button";
import { ChoiceMenu } from "./choice-menu";
import styles from "./time-picker.module.css";

const hours = Array.from({ length: 12 }, (_, index) => ({
  value: String(index + 1),
  label: String(index + 1),
}));
const minutes = Array.from({ length: 60 }, (_, minute) => ({
  value: String(minute).padStart(2, "0"),
  label: String(minute).padStart(2, "0"),
}));

export function TimePicker({
  id,
  value,
  onChange,
  optional = false,
  label = "Start time",
  disabled = false,
}: {
  id: string;
  value: string;
  onChange(value: string): void;
  optional?: boolean;
  label?: string;
  disabled?: boolean;
}) {
  const [storedHour = "9", storedMinute = "00"] = value.split(":");
  const hour24 = Number(storedHour);
  const hour12 = String(hour24 % 12 || 12);
  const period = hour24 < 12 ? "AM" : "PM";
  function selectTime(hour: string, minute: string, meridiem: string) {
    const converted = (Number(hour) % 12) + (meridiem === "PM" ? 12 : 0);
    onChange(`${String(converted).padStart(2, "0")}:${minute}`);
  }
  return (
    <div className={styles.root} role="group" aria-label={label}>
      {optional && (
        <div className={styles.mode}>
          <Button
            type="button"
            size="sm"
            variant={!value ? "secondary" : "ghost"}
            aria-pressed={!value}
            disabled={disabled}
            onClick={() => onChange("")}
          >
            Anytime
          </Button>
          <Button
            type="button"
            size="sm"
            variant={value ? "secondary" : "ghost"}
            aria-pressed={!!value}
            disabled={disabled}
            onClick={() => {
              if (!value) onChange("09:00");
            }}
          >
            Set time
          </Button>
        </div>
      )}
      {(!optional || value) && (
        <div className={styles.fields}>
          <ChoiceMenu
            id={`${id}-hour`}
            menuLabel="Hour"
            value={hour12}
            disabled={disabled}
            options={hours}
            onChange={(next) => selectTime(next, storedMinute, period)}
          />
          <ChoiceMenu
            id={`${id}-minute`}
            menuLabel="Minute"
            value={storedMinute}
            disabled={disabled}
            options={minutes}
            onChange={(next) => selectTime(hour12, next, period)}
          />
          <ChoiceMenu
            id={`${id}-period`}
            menuLabel="AM or PM"
            value={period}
            disabled={disabled}
            options={[
              { value: "AM", label: "AM" },
              { value: "PM", label: "PM" },
            ]}
            onChange={(next) => selectTime(hour12, storedMinute, next)}
          />
        </div>
      )}
    </div>
  );
}
