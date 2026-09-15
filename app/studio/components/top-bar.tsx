"use client";

import { useThemeToggle } from "../hooks";
import type { Health, SaveState, StudioView } from "../types";

type Props = {
  health: Health | null;
  activeView: StudioView;
  saveState: SaveState;
  onViewChange: (view: StudioView) => void;
};

const saveLabels: Record<SaveState, string> = {
  idle: "",
  saving: "正在保存",
  saved: "已保存到 SQLite",
  error: "保存失败，改动仍在本页",
};

export function TopBar({ health, activeView, saveState, onViewChange }: Props) {
  const toggleTheme = useThemeToggle();
  return <header className="topbar">
    <div className="brand">
      <span className="brand-mark" aria-hidden="true" />
      <span className="brand-name">ComMan</span>
    </div>

    <nav className="nav" aria-label="主导航">
      <button type="button" className={`nav-item ${activeView === "studio" ? "active" : ""}`} aria-current={activeView === "studio" ? "page" : undefined} onClick={() => onViewChange("studio")}>工作室</button>
      <button type="button" className={`nav-item ${activeView === "runs" ? "active" : ""}`} aria-current={activeView === "runs" ? "page" : undefined} onClick={() => onViewChange("runs")}>运行记录</button>
    </nav>

    <div className="top-actions">
      {saveState !== "idle" && <span className={`save-state ${saveState}`} role="status">{saveLabels[saveState]}</span>}
      <span className={`provider-pill ${health ? "online" : "offline"}`}>
        <i aria-hidden="true" />
        <b>{health?.provider === "soclaas" ? "SoC LaaS" : "Local Engine"}</b>
        <span>{health?.model ?? "connecting"}</span>
      </span>
      <button type="button" className="theme-toggle" onClick={toggleTheme} aria-label="切换浅色或深色外观">
        <span className="theme-glyph light" aria-hidden="true">☾</span>
        <span className="theme-glyph dark" aria-hidden="true">☀</span>
      </button>
      <a className="api-link" href="http://127.0.0.1:8000/docs" target="_blank" rel="noreferrer">API</a>
    </div>
  </header>;
}
