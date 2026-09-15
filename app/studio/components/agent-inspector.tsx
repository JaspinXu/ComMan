import { useMemo, useState } from "react";
import Image from "next/image";
import { portraitSource } from "../api";
import { sliderLabels } from "../defaults";
import type { Agent, CustomAttribute, Health, InspectorTab, Sliders, ToolManifest } from "../types";

type Props = {
  agent: Agent;
  agentCount: number;
  health: Health | null;
  tools: ToolManifest[];
  generatingPortrait: boolean;
  portraitError?: string;
  deletingAgent: boolean;
  deleteError: string;
  onUpdate: (patch: Partial<Agent>) => void;
  onGeneratePortrait: () => void;
  onDelete: () => void;
};

const tabs: { id: InspectorTab; label: string }[] = [
  { id: "identity", label: "身份" },
  { id: "mind", label: "内心" },
  { id: "tools", label: "能力" },
  { id: "json", label: "{ }" },
];

export function AgentInspector({
  agent, agentCount, health, tools, generatingPortrait, portraitError,
  deletingAgent, deleteError, onUpdate, onGeneratePortrait, onDelete,
}: Props) {
  const [tab, setTab] = useState<InspectorTab>("identity");
  const [newTrait, setNewTrait] = useState("");
  const [newAttributeName, setNewAttributeName] = useState("");
  const [newAttributeContent, setNewAttributeContent] = useState("");
  const [copied, setCopied] = useState(false);
  const attributes = agent.customAttributes ?? [];
  const portrait = portraitSource(agent);
  const jsonConfig = useMemo(() => JSON.stringify({ schema: "ComMan/v1", agent }, null, 2), [agent]);

  function updateAttribute(index: number, patch: Partial<CustomAttribute>) {
    onUpdate({ customAttributes: attributes.map((item, current) => current === index ? { ...item, ...patch } : item) });
  }

  async function copyConfig() {
    try {
      await navigator.clipboard?.writeText(jsonConfig);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch { /* Clipboard access can be refused; the JSON stays selectable. */ }
  }

  return <aside className="sheet">
    <div className="sheet-head">
      <span className="sheet-avatar" style={{ background: agent.color }}>{agent.initials}</span>
      <span className="sheet-identity">
        <strong>{agent.name}</strong>
        <small>{agent.role}</small>
      </span>
    </div>

    <div className="tabs" role="tablist" aria-label="人物配置分区">{tabs.map((item) => <button
      key={item.id}
      type="button"
      role="tab"
      aria-selected={tab === item.id}
      className={tab === item.id ? "active" : ""}
      onClick={() => setTab(item.id)}
    >{item.label}</button>)}</div>

    {tab === "identity" && <div className="sheet-body">
      {portrait
        ? <Image className="sheet-portrait" src={portrait} alt={`${agent.name}，${agent.role}`} width={1024} height={1280} unoptimized />
        : <p className="sheet-portrait">尚未生成形象</p>}
      <label className="field"><span>角色 / 职业</span><input value={agent.role} onChange={(event) => onUpdate({ role: event.target.value })} /></label>
      <label className="field"><span>外观与服装</span><textarea value={agent.outfit} onChange={(event) => onUpdate({ outfit: event.target.value })} /></label>
      <label className="field"><span>性格</span><textarea value={agent.quote} onChange={(event) => onUpdate({ quote: event.target.value })} /></label>

      <section className="attributes">
        <div className="attributes-head">
          <span>
            <b>自定义特征</b>
            <small>自由添加任何特征名称及其对应内容</small>
          </span>
          <em>{attributes.length}/64</em>
        </div>
        {attributes.length > 0 && <div className="attribute-list">{attributes.map((attribute, index) => <div className="attribute-row" key={index}>
          <input aria-label={`特征 ${index + 1} 名称`} value={attribute.name} onChange={(event) => updateAttribute(index, { name: event.target.value })} placeholder="特征名称" />
          <textarea aria-label={`特征 ${index + 1} 内容`} value={attribute.content} onChange={(event) => updateAttribute(index, { content: event.target.value })} placeholder="这个特征的具体内容" />
          <button type="button" onClick={() => onUpdate({ customAttributes: attributes.filter((_, current) => current !== index) })} aria-label={`删除特征 ${attribute.name || index + 1}`}>×</button>
        </div>)}</div>}
        <form className="attribute-form" onSubmit={(event) => {
          event.preventDefault();
          const name = newAttributeName.trim();
          const content = newAttributeContent.trim();
          if (!name || !content || attributes.length >= 64) return;
          onUpdate({ customAttributes: [...attributes, { name, content }] });
          setNewAttributeName(""); setNewAttributeContent("");
        }}>
          <input value={newAttributeName} onChange={(event) => setNewAttributeName(event.target.value)} placeholder="特征名称，如：说话习惯" aria-label="新特征名称" />
          <textarea value={newAttributeContent} onChange={(event) => setNewAttributeContent(event.target.value)} placeholder="填写这个特征对应的内容…" aria-label="新特征内容" />
          <button type="submit" disabled={!newAttributeName.trim() || !newAttributeContent.trim() || attributes.length >= 64}>添加特征</button>
        </form>
      </section>

      <section className="panel-note">
        <b>新人物暂用默认形象</b>
        <p>创建人物时使用固定头像；配置可用的生图模型后，可按人物性格、服装和自定义特征重新生成。</p>
        <button type="button" className="solid-button" onClick={onGeneratePortrait} disabled={generatingPortrait || !health?.image_generation_configured}>
          {generatingPortrait ? "正在生成形象…" : health?.image_generation_configured ? "根据最新配置重新生成" : "未配置形象生成服务"}
        </button>
        {portraitError && <small className="note-error">{portraitError}</small>}
      </section>

      <section className="panel-note danger">
        <b>删除人物</b>
        <p>删除后，该人物不会再参与群聊，也不会在重新启动后恢复。</p>
        <button type="button" className="danger-button" onClick={onDelete} disabled={agentCount <= 1 || deletingAgent}>
          {agentCount <= 1 ? "至少保留一位人物" : `删除 ${agent.name}`}
        </button>
        {deleteError && <small className="note-error">{deleteError}</small>}
      </section>
    </div>}

    {tab === "mind" && <div className="sheet-body">
      <label className="field"><span>世界观 / 判断原则</span><textarea className="tall" value={agent.worldview} onChange={(event) => onUpdate({ worldview: event.target.value })} /></label>
      <div className="sliders">{(Object.keys(sliderLabels) as (keyof Sliders)[]).map((key) => <label className="slider" key={key}>
        <span>{sliderLabels[key]}<b>{agent.sliders[key]}</b></span>
        <input type="range" min="0" max="100" value={agent.sliders[key]} onChange={(event) => onUpdate({ sliders: { ...agent.sliders, [key]: Number(event.target.value) } })} />
      </label>)}</div>
      <div className="traits">
        <span>核心特质</span>
        <div className="trait-chips">{agent.traits.map((trait) => <button key={trait} type="button" onClick={() => onUpdate({ traits: agent.traits.filter((item) => item !== trait) })} aria-label={`移除特质 ${trait}`}>{trait} ×</button>)}</div>
        <form onSubmit={(event) => { event.preventDefault(); if (newTrait.trim()) { onUpdate({ traits: [...agent.traits, newTrait.trim()] }); setNewTrait(""); } }}>
          <input placeholder="添加一个特质" value={newTrait} onChange={(event) => setNewTrait(event.target.value)} aria-label="添加一个特质" />
          <button type="submit" disabled={!newTrait.trim()}>添加</button>
        </form>
      </div>
    </div>}

    {tab === "tools" && <div className="sheet-body">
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
    </div>}

    {tab === "json" && <div className="sheet-body json-view">
      <div className="json-head">
        <span>ComMan.config.json</span>
        <button type="button" onClick={() => void copyConfig()}>{copied ? "已复制" : "复制"}</button>
      </div>
      <pre>{jsonConfig}</pre>
      <p>界面中的每一项都能在这里找到对应字段。</p>
    </div>}

    <div className="provider-card">
      <div>
        <i className={health?.live_provider_configured ? "live" : ""} aria-hidden="true" />
        <b>{health?.provider === "soclaas" ? "SoC LaaS 已连接" : "离线模式"}</b>
      </div>
      <code>Python :8000 → {health?.model ?? "等待连接"}</code>
      <p>{health?.live_provider_configured ? "真实模型推理 · SQLite 运行记录 · 本地工具边界" : "设置 SOCLAAS_API_KEY 后重启即可启用真实推理"}</p>
    </div>
  </aside>;
}
