import type { Dispatch, FormEvent, SetStateAction } from "react";
import { memo } from "react";
import { Dialog } from "./ui/dialog";
import { SubmitTextarea } from "./ui/submit-textarea";
import { AgentPortrait } from "./ui/agent-portrait";
import { ToolUses } from "./ui/tool-uses";
import limits from "../config/limits";
import { useStickToBottom } from "../hooks";
import type { Agent, ChatMessage, NewAgentDraft } from "../types";

type CreateProps = {
  draft: NewAgentDraft;
  error: string;
  onDraftChange: Dispatch<SetStateAction<NewAgentDraft>>;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function CreateAgentDialog({ draft, error, onDraftChange, onClose, onSubmit }: CreateProps) {
  return <Dialog className="create-dialog" labelledBy="create-agent-title" onClose={onClose}>
      <div className="dialog-head">
        <h2 id="create-agent-title">创建一个具体的人</h2>
        <button type="button" className="icon-close" onClick={onClose} aria-label="关闭创建人物对话框">×</button>
      </div>
      <p className="dialog-intro">先定义基本身份。创建后可以继续完善服装、世界观、人格维度和工具权限。</p>
      <form className="dialog-form" onSubmit={onSubmit}>
        <label className="field"><span>姓名</span><input maxLength={limits.agent.nameMax} value={draft.name} onChange={(event) => onDraftChange({ ...draft, name: event.target.value })} placeholder="例如：许墨" required /></label>
        <label className="field"><span>角色 / 职业</span><input maxLength={limits.agent.roleMax} value={draft.role} onChange={(event) => onDraftChange({ ...draft, role: event.target.value })} placeholder="例如：商业分析师" required /></label>
        <div className="field-row">
          <label className="field"><span>英文名</span><input maxLength={limits.agent.nameMax} value={draft.englishName} onChange={(event) => onDraftChange({ ...draft, englishName: event.target.value })} placeholder="XU MO" /></label>
          <label className="field initials"><span>头像字</span><input maxLength={limits.agent.initialsMax} value={draft.initials} onChange={(event) => onDraftChange({ ...draft, initials: event.target.value })} placeholder="墨" /></label>
        </div>
        <label className="field color-field">
          <span>人物色彩</span>
          <span className="color-row">
            <input type="color" value={draft.color} onChange={(event) => onDraftChange({ ...draft, color: event.target.value })} />
            <b style={{ background: draft.color }}>{draft.initials || draft.name.slice(0, 1) || "新"}</b>
            <code>{draft.color}</code>
          </span>
        </label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" onClick={onClose}>取消</button>
          <button type="submit" className="solid-button">创建人物</button>
        </div>
      </form>
  </Dialog>;
}

type ConfirmProps = {
  title: string;
  body: string;
  confirmLabel: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ConfirmDialog({ title, body, confirmLabel, busy, onCancel, onConfirm }: ConfirmProps) {
  return <Dialog className="confirm-dialog" role="alertdialog" labelledBy="confirm-title" onClose={onCancel}>
      <h2 id="confirm-title">{title}</h2>
      <p>{body}</p>
      <div className="dialog-actions">
        <button type="button" onClick={onCancel} disabled={busy}>取消</button>
        <button type="button" className="danger-button" onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
      </div>
  </Dialog>;
}

type ChatProps = {
  agent: Agent;
  messages: ChatMessage[];
  input: string;
  chatting: boolean;
  onInputChange: (value: string) => void;
  onClose: () => void;
  onStop: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function ChatDialog({ agent, messages, input, chatting, onInputChange, onClose, onStop, onSubmit }: ChatProps) {
  const last = messages[messages.length - 1];
  const streamRef = useStickToBottom<HTMLDivElement>(
    `${messages.length}:${last?.content.length ?? 0}:${last?.tools?.length ?? 0}`,
  );
  return <Dialog className="chat-dialog" overlayClassName="chat-overlay" labelledBy="chat-title" onClose={onClose} dismissOnBackdrop={false}>
      <header className="chat-head">
        <div>
          <AgentPortrait agent={agent} className="chat-portrait" alt="" width={96} height={96} sizes="48px" fallback={<span className="chat-portrait" style={{ background: agent.color }}>{agent.initials}</span>} />
          <div>
            <h2 id="chat-title">与 {agent.name} 单聊</h2>
            <p>{agent.role}</p>
          </div>
        </div>
        <button type="button" className="icon-close" onClick={onClose} aria-label="关闭单聊">×</button>
      </header>

      <div className="chat-stream" ref={streamRef} aria-live="polite">
        {messages.length === 0 && <div className="chat-empty">
          <b>{agent.name}</b>
          <p>“{agent.quote}”</p>
          <span>直接说出你想讨论的事情。单聊内容不会存档。</span>
        </div>}
        {messages.map((message, index) => <ChatBubble key={`${message.role}-${index}`} message={message} name={agent.name} />)}
      </div>

      <form className="chat-composer" onSubmit={onSubmit}>
        <SubmitTextarea
          maxLength={limits.chat.messageMax}
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          placeholder={`给 ${agent.name} 发消息…`}
          aria-label={`给 ${agent.name} 发消息`}
        />
        {chatting
          ? <button type="button" className="ghost-button" onClick={onStop}>停止</button>
          : <button type="submit" className="solid-button" disabled={!input.trim()}>发送</button>}
      </form>
  </Dialog>;
}

const ChatBubble = memo(function ChatBubble({ message, name }: { message: ChatMessage; name: string }) {
  const thinking = message.streaming && !message.content;
  const className = ["bubble", message.role, thinking && "pending", message.failed && "failed"].filter(Boolean).join(" ");
  return <div className={className}>
    <small>{message.role === "user" ? "你" : name}</small>
    <ToolUses tools={message.tools} />
    {thinking
      ? <p>正在思考…</p>
      : <p className={message.streaming ? "typing" : undefined}>{message.content}</p>}
  </div>;
});
