import type { InspectorProps } from "./types";
export function ToolsTab({ agent, tools, onUpdate }: InspectorProps) {
  return <div className="sheet-body">
      <p className="tool-count"><b>{agent.tools.length}</b> 个工具已允许。发言时人物会自己判断要不要用，用过的工具会显示在那条发言上方。</p>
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
