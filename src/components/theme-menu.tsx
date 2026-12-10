"use client";
import themeStyles from "./theme-menu.module.css";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "./ui/button";

export function ThemeMenu() {
  const { resolvedTheme, setTheme } = useTheme();
  const nextTheme = resolvedTheme === "dark" ? "light" : "dark";
  const nextThemeLabel = `Switch to ${nextTheme} theme`;

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={nextThemeLabel}
      title={nextThemeLabel}
      onClick={() => setTheme(nextTheme)}
    >
      <Sun size={18} className={themeStyles["theme-sun"]} />
      <Moon size={18} className={themeStyles["theme-moon"]} />
    </Button>
  );
}
