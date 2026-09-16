import enums from "../../../shared/enums.json";
import { memo } from "react";
import styles from "../styles/run-history.module.css";
import controls from "../styles/controls.module.css";
import { useMemo, useState } from "react";
import type { RunSummary } from "../types";

type Props = {
  runs: RunSummary[];
  selectedRun: RunSummary | null;
  loading: boolean;
  error: string;
  onSelect: (runId: string) => void;
  onRefresh: () => void;
};

function formatTime(value: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date(value));
}

const statusLabels: Record<string, string> = {
  completed: "已完成",
  running: "运行中",
  failed: "失败",
  cancelled: "已中断",
};

const filters = [
  { id: "all", label: "全部" },
  ...enums.runStatus.filter((status) => status !== "running").map((id) => ({ id, label: statusLabels[id] })),
];

export const RunHistory = memo(function RunHistory({ runs, selectedRun, loading, error, onSelect, onRefresh }: Props) {
  const [filter, setFilter] = useState("all");
  const visible = useMemo(() => filter === "all" ? runs : runs.filter((run) => run.status === filter), [runs, filter]);
  const transcript = selectedRun?.events.filter((event) => event.type === "message" || event.type === "error" || event.type === "tool") ?? [];

  return <section className={`archive ${styles.scope} ${controls.scope}`}>
    <header className="archive-head">
      <div>
        <h1>运行记录</h1>
        <p>每次多 Agent 对话的背景、问题、模型和发言均从 SQLite 读取。</p>
      </div>
      <div className="archive-tools">
        <code className="provenance">ARCHIVE / SQLITE</code>
        <button type="button" onClick={onRefresh} disabled={loading}>{loading ? "读取中…" : "刷新记录"}</button>
      </div>
    </header>

    {runs.length > 0 && <div className="archive-filters" role="group" aria-label="按状态筛选">{filters.map((item) => <button
      key={item.id}
      type="button"
      className={filter === item.id ? "active" : ""}
      aria-pressed={filter === item.id}
      onClick={() => setFilter(item.id)}
    >{item.label}</button>)}</div>}

    {error && <p className="archive-error" role="alert">{error}</p>}

    {!loading && !error && runs.length === 0 && <div className="archive-empty">
      <b>还没有运行记录</b>
      <p>返回工作室向所有 Agent 提问，完成后的对话会出现在这里。</p>
    </div>}

    {runs.length > 0 && <div className="archive-layout">
      <nav className="run-list" aria-label="历史运行列表">{visible.map((run) => <button
        type="button"
        key={run.id}
        className={selectedRun?.id === run.id ? "active" : ""}
        aria-current={selectedRun?.id === run.id ? "true" : undefined}
        onClick={() => onSelect(run.id)}
      >
        <span className="run-meta">
          <i className={`run-status ${run.status}`} aria-hidden="true" />
          {statusLabels[run.status] ?? run.status}
          <time>{formatTime(run.created_at)}</time>
        </span>
        <b>{run.prompt}</b>
        <small>{run.model}</small>
      </button>)}
      {visible.length === 0 && <p className="run-list-empty">没有符合这个状态的记录。</p>}</nav>

      <article className="run-detail">
        {!selectedRun && <p className="run-detail-hint">选择一条记录查看完整对话。</p>}
        {selectedRun && <>
          <div className="run-detail-meta">
            <span>{formatTime(selectedRun.created_at)}</span>
            <span>{selectedRun.provider} / {selectedRun.model}</span>
            <span className={`run-status-text ${selectedRun.status}`}>{statusLabels[selectedRun.status] ?? selectedRun.status}</span>
            <code>{selectedRun.id.slice(0, 12)}</code>
          </div>
          <section className="run-background">
            <h2>故事背景</h2>
            <p>{selectedRun.background}</p>
          </section>
          <section className="run-question">
            <h2>用户提问</h2>
            <p>{selectedRun.prompt}</p>
          </section>
          <div className="run-transcript">{transcript.length === 0
            ? <p className="run-detail-hint">这条记录没有可展示的发言。</p>
            : transcript.map((event, index) => <div className={`run-event ${event.type}`} key={event.id ?? `${event.sequence}-${index}`}>
              <span>{event.agent_name?.slice(0, 1) ?? (event.type === "error" ? "!" : "·")}</span>
              <div>
                <small>{event.agent_name ?? (event.type === "error" ? "系统错误" : "工具")}</small>
                <p>{event.content}</p>
              </div>
            </div>)}</div>
        </>}
      </article>
    </div>}
  </section>;
});
