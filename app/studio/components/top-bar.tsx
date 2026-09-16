"use client";
import styles from "../styles/top-bar.module.css";
import controls from "../styles/controls.module.css";

import { apiDocsUrl } from "../config/env";
import { useThemeToggle } from "../hooks";
import type { Connection, Health, SaveState, StudioView } from "../types";

type Props = {
  connection?: Connection | null;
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

export function TopBar({ health, activeView, saveState, onViewChange, connection }: Props) {
  const toggleTheme = useThemeToggle();
  return <header className={`topbar ${styles.scope} ${controls.scope}`}>
    <div className="brand">
      <span className="brand-mark" aria-hidden="true" />
      <span className="brand-name">ComMan</span>
    </div>

    <nav className="nav" aria-label="主导航">
      <button type="button" className={`nav-item ${activeView === "studio" ? "active" : ""}`} aria-current={activeView === "studio" ? "page" : undefined} onClick={() => onViewChange("studio")}>工作室</button>
      <button type="button" className={`nav-item ${activeView === "runs" ? "active" : ""}`} aria-current={activeView === "runs" ? "page" : undefined} onClick={() => onViewChange("runs")}>运行记录</button>
    </nav>

    <div className="top-actions">
      {connection && connection !== "online" && <span className="connection-warning" role="status">{connection === "offline" ? "后端连接不可用，正在显示本地配置" : "部分数据未能读取，正在显示可用配置"}</span>}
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
      <a className="api-link" href={apiDocsUrl()} target="_blank" rel="noreferrer">API</a>
    </div>
  </header>;
}
