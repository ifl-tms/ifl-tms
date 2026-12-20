"use client";

import { IconMoon } from "./icons";

export function ThemeToggle() {
  const toggle = () => {
    const dark = document.documentElement.classList.toggle("dark");
    localStorage.setItem("ifl-theme", dark ? "dark" : "light");
  };
  return (
    <button className="btn btn-ghost" onClick={toggle} aria-label="Toggle dark mode" title="Dark mode">
      <IconMoon />
    </button>
  );
}
