import { memo } from "react";
import styles from "../styles/agent-rail.module.css";
import controls from "../styles/controls.module.css";
import type { AgentIdentity } from "../types";

type Props = {
  agents: AgentIdentity[];
  selectedId: string;
  speakingId?: string;
  onSelect: (agentId: string) => void;
  onCreate: () => void;
};

export const AgentRail = memo(function AgentRail({ agents, selectedId, speakingId, onSelect, onCreate }: Props) {
  return <aside className={`rail ${styles.scope} ${controls.scope}`}>
    <div className="rail-head">
      <span>你的成员</span>
      <b>{agents.length}</b>
    </div>
    <div className="cast-list">{agents.map((agent) => <button
      key={agent.id}
      type="button"
      className={`cast-member ${agent.id === selectedId ? "selected" : ""} ${agent.id === speakingId ? "speaking" : ""}`}
      aria-current={agent.id === selectedId ? "true" : undefined}
      onClick={() => onSelect(agent.id)}
    >
      <span className="cast-avatar" style={{ background: agent.color }}>{agent.initials}</span>
      <span className="cast-identity">
        <strong>{agent.name}</strong>
        <small>{agent.role}</small>
      </span>
      {agent.id === speakingId && <span className="cast-live" title="正在发言">正在发言</span>}
    </button>)}</div>
    <button type="button" className="cast-add" onClick={onCreate}>添加新人物</button>
  </aside>;
});
