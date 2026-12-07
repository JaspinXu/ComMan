import styles from "../styles/agent-inspector.module.css";
import controls from "../styles/controls.module.css";
import { useState } from "react";
import type { InspectorTab } from "../types";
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
  const { agent } = props;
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
  </aside>;
}
