/** The tools a reply used, shown above its text as quiet one-line notes. */
export function ToolUses({ tools }: { tools?: string[] }) {
  if (!tools?.length) return null;
  return <ul className="tool-uses" aria-label="用到的工具">
    {tools.map((tool, index) => <li key={index}>{tool}</li>)}
  </ul>;
}
