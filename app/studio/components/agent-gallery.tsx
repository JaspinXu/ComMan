import type { CSSProperties } from "react";
import Image from "next/image";
import { portraitSource } from "../api";
import type { Agent, Health } from "../types";

type Props = {
  groupName: string;
  agents: Agent[];
  selectedId: string;
  health: Health | null;
  speakingId?: string;
  generatingPortraits: string[];
  portraitErrors: Record<string, string>;
  onGroupNameChange: (value: string) => void;
  onGroupNameCommit: () => void;
  onSelect: (agentId: string) => void;
  onChat: (agentId: string) => void;
  onCreate: () => void;
};

export function CastStrip({
  groupName, agents, selectedId, health, speakingId, generatingPortraits, portraitErrors,
  onGroupNameChange, onGroupNameCommit, onSelect, onChat, onCreate,
}: Props) {
  return <div className="cast">
    <div className="stage-head">
      <input
        className="group-name-input"
        aria-label="团体名称"
        value={groupName}
        maxLength={80}
        onChange={(event) => onGroupNameChange(event.target.value)}
        onBlur={onGroupNameCommit}
        onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
      />
      <div className="stage-meta">
        <p>{agents.length} 人在场，{health ? "后端在线" : "等待后端"}</p>
        <p>点击名称即可编辑；运行与发言持久化到 SQLite。</p>
      </div>
    </div>

    <ul className="cast-strip">{agents.map((agent) => {
      const portrait = portraitSource(agent);
      const generating = generatingPortraits.includes(agent.id);
      return <li
        key={agent.id}
        className={`cast-card ${agent.id === selectedId ? "selected" : ""} ${agent.id === speakingId ? "speaking" : ""}`}
        style={{ "--agent": agent.color } as CSSProperties}
      >
        <button type="button" className="cast-portrait" onClick={() => onSelect(agent.id)} aria-label={`编辑 ${agent.name} 的人物配置`}>
          {portrait
            ? <Image src={portrait} alt={`${agent.name}，${agent.role}`} width={1024} height={1280} unoptimized />
            : <span className="portrait-pending">
              <b>{generating ? "生成中" : agent.initials}</b>
              <small>{portraitErrors[agent.id] || "尚未生成形象"}</small>
            </span>}
        </button>
        <div className="cast-caption">
          <span>
            <strong>{agent.name}</strong>
            <small>{agent.role}</small>
          </span>
          <button type="button" className="ghost-button" onClick={() => onChat(agent.id)} aria-label={`与 ${agent.name} 进行一对一对话`}>1v1 对话</button>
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
}
