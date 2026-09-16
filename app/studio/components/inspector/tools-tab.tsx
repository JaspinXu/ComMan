import type { InspectorProps } from "./types";
export function ToolsTab({ agent, tools, onUpdate }: InspectorProps) {
  return <div className="sheet-body">
      <p className="tool-count"><b>{agent.tools.length}</b> 个能力已授权，边界由 Python 工具注册表决定。</p>
      <div className="tool-list">{tools.map((tool) => {
        const enabled = agent.tools.includes(tool.id);
        return <button
          key={tool.id}
          type="button"
          className={enabled ? "enabled" : ""}
          aria-pressed={enabled}
          onClick={() => onUpdate({ tools: enabled ? agent.tools.filter((item) => item !== tool.id) : [...agent.tools, tool.id] })}
        >
          <span className="tool-name">
            <b>{tool.label}</b>
            <small>{tool.description}</small>
          </span>
          <em>{enabled ? "已允许" : "未授权"}</em>
        </button>;
      })}</div>
    </div>;
}
