import styles from "../styles/ensemble-panel.module.css";
import controls from "../styles/controls.module.css";
import { SubmitTextarea } from "./ui/submit-textarea";
import limits from "../config/limits";
import { useState, type CSSProperties, type FormEvent } from "react";
import { useStickToBottom } from "../hooks";
import { ToolUses } from "./ui/tool-uses";
import type { AgentIdentity, EnsembleLine, Health, ModelOption } from "../types";

type Props = {
  agents: AgentIdentity[];
  health: Health | null;
  models: ModelOption[];
  model: string;
  background: string;
  question: string;
  conversation: EnsembleLine[];
  running: boolean;
  speaking: AgentIdentity | null;
  onModelChange: (value: string) => void;
  onBackgroundChange: (value: string) => void;
  onQuestionChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onStop: () => void;
  onClear: () => void;
};

export function EnsemblePanel({
  agents, health, models, model, background, question, conversation, running, speaking,
  onModelChange, onBackgroundChange, onQuestionChange, onSubmit, onStop, onClear,
}: Props) {
  const last = conversation[conversation.length - 1];
  // Follow the reply as it grows, not only when a new line arrives.
  const transcriptRef = useStickToBottom<HTMLDivElement>(
    `${conversation.length}:${last?.content.length ?? 0}:${last?.tools?.length ?? 0}:${running}`,
  );
  const replyUnderway = Boolean(last?.streaming && last.content);
  const canAsk = Boolean(health) && background.trim().length > 0 && question.trim().length > 0;
  // The scene starts open so a new reader sees what everyone is told; once a
  // round starts it folds away to give the conversation the room.
  const [sceneOpen, setSceneOpen] = useState(conversation.length === 0);
  const submit = (event: FormEvent<HTMLFormElement>) => {
    if (canAsk) setSceneOpen(false);
    onSubmit(event);
  };

  return <section className={`ensemble ${styles.scope} ${controls.scope}`}>
    <details className="scene" open={sceneOpen} onToggle={(event) => setSceneOpen(event.currentTarget.open)}>
      <summary>
        <span className="scene-summary">共同场景</span>
        <span className="scene-preview">{background.trim() || "尚未设置"}</span>
        <span className="rule-chip">依次回答 · 自主交流</span>
      </summary>
      <label className="scene-field">
        <span>整体故事背景</span>
        <textarea
          maxLength={limits.run.backgroundMax}
          value={background}
          onChange={(event) => onBackgroundChange(event.target.value)}
          placeholder="例如：三位成员受邀来到一座封闭研究站，需要在资源有限的情况下共同作出决定……"
          aria-label="整体故事背景"
        />
        <small>这个背景会在每一轮完整提供给所有 Agent。后回答者能看到前面成员的发言，可以主动补充、追问或反驳。</small>
      </label>
    </details>

    <div className="transcript" ref={transcriptRef} aria-live="polite">
      {conversation.length === 0 && <div className="transcript-empty">
        <p>写下共同场景，然后向所有人提问。</p>
        <p>{agents.map((agent) => agent.name).join("、")} 会依次回答，后面的人读得到前面的发言。</p>
      </div>}

      {conversation.map((line, index) => {
        const agent = line.agent_id ? agents.find((item) => item.id === line.agent_id) : null;
        return <article
          key={`${line.speaker_type}-${index}`}
          className={`turn ${line.speaker_type}`}
          style={agent ? { "--agent": agent.color } as CSSProperties : undefined}
        >
          <span className="turn-avatar">{agent ? agent.initials : line.speaker_type === "user" ? "你" : "!"}</span>
          <div className="turn-body">
            <small>{line.name}{agent ? ` · ${agent.role}` : ""}</small>
            <ToolUses tools={line.tools} />
            {line.content && <p className={line.streaming ? "typing" : undefined}>{line.content}</p>}
          </div>
        </article>;
      })}

      {running && !replyUnderway && <p className="waiting">
        <span className="waiting-dots" aria-hidden="true"><i /><i /><i /></span>
        {speaking ? `${speaking.name} 正在组织回应…` : "正在准备这一轮…"}
      </p>}
    </div>

    <form className="composer" onSubmit={submit}>
      <SubmitTextarea
        maxLength={limits.run.promptMax}
        value={question}
        onChange={(event) => onQuestionChange(event.target.value)}
        placeholder="在这个背景下，向所有 Agent 提问……"
        aria-label="向所有 Agent 提问"
      />
      <div className="composer-side">
        <label className="model-select">
          <span>模型</span>
          <select value={model} onChange={(event) => onModelChange(event.target.value)} disabled={running || models.length <= 1}>
            {models.length === 0 && <option value="">读取中</option>}
            {models.map((option) => <option key={option.id} value={option.id}>{option.id}</option>)}
          </select>
        </label>
        {running
          ? <button type="button" className="stop-button" onClick={onStop}>停止这一轮</button>
          : <button type="submit" className="ask-button" disabled={!canAsk}>问所有人</button>}
        <button type="button" className="ghost-button" onClick={onClear} disabled={running || conversation.length === 0}>清空对话</button>
      </div>
    </form>
  </section>;
}
