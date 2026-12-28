import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

type ThemeMode = "dark" | "light";

function getInitialTheme(): ThemeMode {
  try {
    const saved =
      window.localStorage.getItem("avioa-theme") ??
      window.localStorage.getItem("avioa_theme");
    if (saved === "light" || saved === "dark") return saved;
  } catch {
    // ignore storage errors
  }
  const attr = document.documentElement.getAttribute("data-theme");
  return attr === "light" ? "light" : "dark";
}

export function ThemeToggle({
  theme: controlledTheme,
  onToggle,
}: {
  theme?: ThemeMode;
  onToggle?: () => void;
}) {
  const [internalTheme, setInternalTheme] = useState<ThemeMode>(getInitialTheme);
  const theme = controlledTheme ?? internalTheme;

  useEffect(() => {
    if (controlledTheme) return;
    document.documentElement.setAttribute("data-theme", internalTheme);
    try {
      window.localStorage.setItem("avioa-theme", internalTheme);
      window.localStorage.setItem("avioa_theme", internalTheme);
    } catch {
      // ignore storage errors
    }
  }, [controlledTheme, internalTheme]);

  const isDark = theme === "dark";

  function handleClick() {
    if (onToggle) {
      onToggle();
      return;
    }
    setInternalTheme((prev) => (prev === "dark" ? "light" : "dark"));
  }

  return (
    <button
      type="button"
      className={`theme-icon-btn ${isDark ? "is-dark" : "is-light"}`}
      aria-label={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      title={isDark ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
      onClick={handleClick}
    >
      <span key={theme} className="theme-icon-swap">
        {isDark ? <Sun size={16} strokeWidth={2.1} /> : <Moon size={16} strokeWidth={2.1} />}
      </span>
    </button>
  );
}
