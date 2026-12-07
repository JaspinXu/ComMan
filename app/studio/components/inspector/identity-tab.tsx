import type { InspectorProps } from "./types";
import limits from "../../config/limits";
import { useState, type FormEvent } from "react";
import type { CustomAttribute } from "../../types";
import { AgentPortrait } from "../ui/agent-portrait";
export function IdentityTab({ agent, agentCount, health, generatingPortrait, portraitError, deletingAgent, deleteError, onUpdate, onGeneratePortrait, onDelete }: InspectorProps) {
  const [newAttributeName, setNewAttributeName] = useState("");
  const [newAttributeContent, setNewAttributeContent] = useState("");
  const attributes = agent.customAttributes ?? [];
  function updateAttribute(index: number, patch: Partial<CustomAttribute>) { onUpdate({ customAttributes: attributes.map((item, current) => current === index ? { ...item, ...patch } : item) }); }
  function addAttribute(event: FormEvent) {
    event.preventDefault();
    const name = newAttributeName.trim(); const content = newAttributeContent.trim();
    if (!name || !content || attributes.length >= limits.agent.customAttributesMax) return;
    onUpdate({ customAttributes: [...attributes, { name, content }] });
    setNewAttributeName(""); setNewAttributeContent("");
  }
  return <div className="sheet-body">
      <AgentPortrait agent={agent} className="sheet-portrait" alt={`${agent.name}，${agent.role}`} width={1024} height={1280} sizes="(max-width: 880px) 100vw, 312px" fallback={<p className="sheet-portrait">尚未生成形象</p>} />
      <div className="identity-grid">
        <label className="field"><span>姓名</span><input required maxLength={limits.agent.nameMax} value={agent.name} onChange={(event) => onUpdate({ name: event.target.value })} /></label>
        <label className="field"><span>英文名</span><input required maxLength={limits.agent.nameMax} value={agent.englishName} onChange={(event) => onUpdate({ englishName: event.target.value })} /></label>
        <label className="field"><span>头像字</span><input required maxLength={limits.agent.initialsMax} value={agent.initials} onChange={(event) => onUpdate({ initials: event.target.value })} /></label>
        <label className="field"><span>代表色</span><input type="color" value={agent.color} onChange={(event) => onUpdate({ color: event.target.value })} /></label>
      </div>
      <label className="field"><span>角色 / 职业</span><input maxLength={limits.agent.roleMax} value={agent.role} onChange={(event) => onUpdate({ role: event.target.value })} /></label>
      <label className="field"><span>外观与服装</span><textarea maxLength={limits.agent.outfitMax} value={agent.outfit} onChange={(event) => onUpdate({ outfit: event.target.value })} /></label>
      <label className="field"><span>性格</span><textarea maxLength={limits.agent.quoteMax} value={agent.quote} onChange={(event) => onUpdate({ quote: event.target.value })} /></label>

      <section className="attributes">
        <div className="attributes-head">
          <span>
            <b>自定义特征</b>
            <small>自由添加任何特征名称及其对应内容</small>
          </span>
          <em>{attributes.length}/{limits.agent.customAttributesMax}</em>
        </div>
        {attributes.length > 0 && <div className="attribute-list">{attributes.map((attribute, index) => <div className="attribute-row" key={index}>
          <input aria-label={`特征 ${index + 1} 名称`} maxLength={limits.agent.attributeNameMax} value={attribute.name} onChange={(event) => updateAttribute(index, { name: event.target.value })} placeholder="特征名称" />
          <textarea aria-label={`特征 ${index + 1} 内容`} maxLength={limits.agent.attributeContentMax} value={attribute.content} onChange={(event) => updateAttribute(index, { content: event.target.value })} placeholder="这个特征的具体内容" />
          <button type="button" onClick={() => onUpdate({ customAttributes: attributes.filter((_, current) => current !== index) })} aria-label={`删除特征 ${attribute.name || index + 1}`}>×</button>
        </div>)}</div>}
        <form className="attribute-form" onSubmit={addAttribute}>
          <input maxLength={limits.agent.attributeNameMax} value={newAttributeName} onChange={(event) => setNewAttributeName(event.target.value)} placeholder="特征名称，如：说话习惯" aria-label="新特征名称" />
          <textarea maxLength={limits.agent.attributeContentMax} value={newAttributeContent} onChange={(event) => setNewAttributeContent(event.target.value)} placeholder="填写这个特征对应的内容…" aria-label="新特征内容" />
          <button type="submit" disabled={!newAttributeName.trim() || !newAttributeContent.trim() || attributes.length >= limits.agent.customAttributesMax}>添加特征</button>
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
    </div>;
}
