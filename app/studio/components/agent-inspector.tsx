import styles from "../styles/agent-inspector.module.css";
import controls from "../styles/controls.module.css";
import { useState } from "react";
import type { InspectorTab } from "../types";
import { apiHostLabel } from "../config/env";
import type { InspectorProps } from "./inspector/types";
import { IdentityTab } from "./inspector/identity-tab";
import { MindTab } from "./inspector/mind-tab";
import { ToolsTab } from "./inspector/tools-tab";
import { JsonTab } from "./inspector/json-tab";
const tabs: { id: InspectorTab; label: string }[] = [
  { id: "identity", label: "身份" },
  { id: "mind", label: "内心" },
  { id: "tools", label: "能力" },
  { id: "json", label: "{ }" },
];

export function AgentInspector(props: InspectorProps) {
  const { agent, health } = props;
  const [tab, setTab] = useState<InspectorTab>("identity");
  return <aside className={`sheet ${styles.scope} ${controls.scope}`}>
    <div className="sheet-head">
      <span className="sheet-avatar" style={{ background: agent.color }}>{agent.initials}</span>
      <span className="sheet-identity">
        <strong>{agent.name}</strong>
        <small>{agent.role}</small>
      </span>
    </div>

    <div className="tabs" role="tablist" aria-label="人物配置分区">{tabs.map((item) => <button
      key={item.id}
      type="button"
      role="tab"
      aria-selected={tab === item.id}
      className={tab === item.id ? "active" : ""}
      onClick={() => setTab(item.id)}
    >{item.label}</button>)}</div>

    {tab === "identity" && <IdentityTab {...props} />}
    {tab === "mind" && <MindTab {...props} />}
    {tab === "tools" && <ToolsTab {...props} />}
    {tab === "json" && <JsonTab {...props} />}

    <div className="provider-card">
      <div>
        <i className={health?.live_provider_configured ? "live" : ""} aria-hidden="true" />
        <b>{health?.provider === "soclaas" ? "SoC LaaS 已连接" : "离线模式"}</b>
      </div>
      <code>{apiHostLabel()} → {health?.model ?? "等待连接"}</code>
      <p>{health?.live_provider_configured ? "真实模型推理 · SQLite 运行记录 · 本地工具边界" : "设置 SOCLAAS_API_KEY 后重启即可启用真实推理"}</p>
    </div>
  </aside>;
}
