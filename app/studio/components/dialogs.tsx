import type { Dispatch, FormEvent, SetStateAction } from "react";
import Image from "next/image";
import { portraitSource } from "../api";
import { useDialogBehaviour, useStickToBottom } from "../hooks";
import type { Agent, ChatMessage, NewAgentDraft } from "../types";

type CreateProps = {
  draft: NewAgentDraft;
  error: string;
  onDraftChange: Dispatch<SetStateAction<NewAgentDraft>>;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function CreateAgentDialog({ draft, error, onDraftChange, onClose, onSubmit }: CreateProps) {
  const ref = useDialogBehaviour(onClose);
  return <div className="overlay">
    <button type="button" className="overlay-dismiss" tabIndex={-1} aria-hidden="true" onClick={onClose} />
    <section className="dialog create-dialog" role="dialog" aria-modal="true" aria-labelledby="create-agent-title" ref={ref as React.Ref<HTMLElement>}>
      <div className="dialog-head">
        <h2 id="create-agent-title">创建一个具体的人</h2>
        <button type="button" className="icon-close" onClick={onClose} aria-label="关闭创建人物对话框">×</button>
      </div>
      <p className="dialog-intro">先定义基本身份。创建后可以继续完善服装、世界观、人格维度和工具权限。</p>
      <form className="dialog-form" onSubmit={onSubmit}>
        <label className="field"><span>姓名</span><input maxLength={80} value={draft.name} onChange={(event) => onDraftChange({ ...draft, name: event.target.value })} placeholder="例如：许墨" required /></label>
        <label className="field"><span>角色 / 职业</span><input maxLength={120} value={draft.role} onChange={(event) => onDraftChange({ ...draft, role: event.target.value })} placeholder="例如：商业分析师" required /></label>
        <div className="field-row">
          <label className="field"><span>英文名</span><input maxLength={80} value={draft.englishName} onChange={(event) => onDraftChange({ ...draft, englishName: event.target.value })} placeholder="XU MO" /></label>
          <label className="field initials"><span>头像字</span><input maxLength={4} value={draft.initials} onChange={(event) => onDraftChange({ ...draft, initials: event.target.value })} placeholder="墨" /></label>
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
    </section>
  </div>;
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
  const ref = useDialogBehaviour(onCancel);
  return <div className="overlay">
    <button type="button" className="overlay-dismiss" tabIndex={-1} aria-hidden="true" onClick={onCancel} />
    <section className="dialog confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" ref={ref as React.Ref<HTMLElement>}>
      <h2 id="confirm-title">{title}</h2>
      <p>{body}</p>
      <div className="dialog-actions">
        <button type="button" onClick={onCancel} disabled={busy}>取消</button>
        <button type="button" className="danger-button" onClick={onConfirm} disabled={busy}>{confirmLabel}</button>
      </div>
    </section>
  </div>;
}

type ChatProps = {
  agent: Agent;
  messages: ChatMessage[];
  input: string;
  chatting: boolean;
  onInputChange: (value: string) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
};

export function ChatDialog({ agent, messages, input, chatting, onInputChange, onClose, onSubmit }: ChatProps) {
  const ref = useDialogBehaviour(onClose);
  const streamRef = useStickToBottom<HTMLDivElement>(messages.length + (chatting ? 0.5 : 0));
  const portrait = portraitSource(agent);
  return <div className="overlay chat-overlay">
    <section className="dialog chat-dialog" role="dialog" aria-modal="true" aria-labelledby="chat-title" ref={ref as React.Ref<HTMLElement>}>
      <header className="chat-head">
        <div>
          {portrait
            ? <Image className="chat-portrait" src={portrait} alt="" width={96} height={96} unoptimized />
            : <span className="chat-portrait" style={{ background: agent.color }}>{agent.initials}</span>}
          <div>
            <h2 id="chat-title">与 {agent.name} 对话</h2>
            <p>{agent.role}</p>
          </div>
        </div>
        <button type="button" className="icon-close" onClick={onClose} aria-label="关闭一对一对话">×</button>
      </header>

      <div className="chat-stream" ref={streamRef} aria-live="polite">
        {messages.length === 0 && <div className="chat-empty">
          <b>{agent.name}</b>
          <p>“{agent.quote}”</p>
          <span>直接说出你想讨论的事情。</span>
        </div>}
        {messages.map((message, index) => <div key={`${message.role}-${index}`} className={`bubble ${message.role}`}>
          <small>{message.role === "user" ? "你" : agent.name}</small>
          <p>{message.content}</p>
        </div>)}
        {chatting && <div className="bubble assistant pending"><small>{agent.name}</small><p>正在思考…</p></div>}
      </div>

      <form className="chat-composer" onSubmit={onSubmit}>
        <textarea
          value={input}
          onChange={(event) => onInputChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit();
          }}
          placeholder={`给 ${agent.name} 发消息…`}
          aria-label={`给 ${agent.name} 发消息`}
        />
        <button type="submit" className="solid-button" disabled={!input.trim() || chatting}>发送</button>
      </form>
    </section>
  </div>;
}
