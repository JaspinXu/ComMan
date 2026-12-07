import { memo } from "react";
import styles from "../styles/agent-gallery.module.css";
import controls from "../styles/controls.module.css";
import type { CSSProperties } from "react";
import { AgentPortrait } from "./ui/agent-portrait";
import limits from "../config/limits";
import type { AgentIdentity, Health } from "../types";

type Props = {
  groupName: string;
  agents: AgentIdentity[];
  selectedId: string;
  health: Health | null;
  speakingId?: string;
  /** Once a conversation starts, the cast shrinks to a row of chips to give the talk room. */
  compact?: boolean;
  generatingPortraits: string[];
  portraitErrors: Record<string, string>;
  onGroupNameChange: (value: string) => void;
  onGroupNameCommit: () => void;
  onSelect: (agentId: string) => void;
  onChat: (agentId: string) => void;
  onCreate: () => void;
};

export const CastStrip = memo(function CastStrip({
  groupName, agents, selectedId, health, speakingId, compact = false, generatingPortraits, portraitErrors,
  onGroupNameChange, onGroupNameCommit, onSelect, onChat, onCreate,
}: Props) {
  return <div className={`cast ${compact ? "compact" : ""} ${styles.scope} ${controls.scope}`}>
    <div className="stage-head">
      <input
        className="group-name-input"
        aria-label="团体名称"
        value={groupName}
        maxLength={limits.agent.nameMax}
        onChange={(event) => onGroupNameChange(event.target.value)}
        onBlur={onGroupNameCommit}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
      />
      <div className="stage-meta">
        <p>{agents.length} 人在场，{health ? "后端在线" : "等待后端"}</p>
        <p>群聊会存进运行记录，单聊不留存。</p>
      </div>
    </div>

    <ul className="cast-strip">{agents.map((agent) => {
      const generating = generatingPortraits.includes(agent.id);
      return <li
        key={agent.id}
        className={`cast-card ${agent.id === selectedId ? "selected" : ""} ${agent.id === speakingId ? "speaking" : ""}`}
        style={{ "--agent": agent.color } as CSSProperties}
      >
        <button type="button" className="cast-portrait" onClick={() => onSelect(agent.id)} aria-label={`编辑 ${agent.name} 的人物配置`}>
          <AgentPortrait agent={agent} alt={`${agent.name}，${agent.role}`} width={1024} height={1280} sizes="176px" fallback={<span className="portrait-pending"><b>{generating ? "生成中" : agent.initials}</b><small>{portraitErrors[agent.id] || "尚未生成形象"}</small></span>} />
        </button>
        <div className="cast-caption">
          <span>
            <strong>{agent.name}</strong>
            <small>{agent.role}</small>
          </span>
          <button type="button" className="ghost-button" onClick={() => onChat(agent.id)} aria-label={`与 ${agent.name} 单独聊天`}>单聊</button>
        </div>
      </li>;
    })}
    <li className="cast-slot-item">
      <button type="button" className="cast-slot" onClick={onCreate}>
        <b aria-hidden="true">＋</b>
        添加新人物
      </button>
    </li></ul>
  </div>;
});
