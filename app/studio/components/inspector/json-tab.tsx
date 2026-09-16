import { useEffect, useMemo, useRef, useState } from "react";
import type { InspectorProps } from "./types";
export function JsonTab({ agent }: InspectorProps) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const jsonConfig = useMemo(() => JSON.stringify({ schema: "ComMan/v1", agent }, null, 2), [agent]);
  async function copyConfig() { try { await navigator.clipboard?.writeText(jsonConfig); setCopied(true); clearTimeout(timer.current); timer.current = setTimeout(() => setCopied(false), 1600); } catch { /* JSON remains selectable when clipboard access is denied. */ } }
  return <div className="sheet-body json-view">
      <div className="json-head">
        <span>ComMan.config.json</span>
        <button type="button" onClick={() => void copyConfig()}>{copied ? "已复制" : "复制"}</button>
      </div>
      <pre>{jsonConfig}</pre>
      <p>界面中的每一项都能在这里找到对应字段。</p>
    </div>;
}
