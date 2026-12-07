"use client";
import styles from "../styles/top-bar.module.css";
import controls from "../styles/controls.module.css";

import { useSyncExternalStore } from "react";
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
  saved: "已保存",
  error: "保存失败，改动仍在本页",
};

const noSubscription = () => () => {};

function providerHint(health: Health | null): string {
  if (!health) return "正在连接后端";
  return health.live_provider_configured
    ? `由 ${health.model} 实时生成回复`
    : "本地演示模式：回复是预设文本。配置 SOCLAAS_API_KEY 后重启后端即可接入真实模型";
}

export function TopBar({ health, activeView, saveState, onViewChange, connection }: Props) {
  const toggleTheme = useThemeToggle();
  // The docs host depends on the page's hostname, so it is read only in the
  // browser; the server snapshot leaves the link bare to keep hydration stable.
  const docsUrl = useSyncExternalStore(noSubscription, apiDocsUrl, () => undefined);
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
      <span className={`provider-pill ${health ? "online" : "offline"}`} title={providerHint(health)}>
        <i aria-hidden="true" />
        <b>{health?.provider === "soclaas" ? "SoC LaaS" : "本地演示"}</b>
        <span>{health?.model ?? "连接中"}</span>
      </span>
      <button type="button" className="theme-toggle" onClick={toggleTheme} aria-label="切换浅色或深色外观">
        <span className="theme-glyph light" aria-hidden="true">☾</span>
        <span className="theme-glyph dark" aria-hidden="true">☀</span>
      </button>
      <a className="api-link" href={docsUrl} target="_blank" rel="noreferrer" title="后端接口文档">API</a>
    </div>
  </header>;
}
