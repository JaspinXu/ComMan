import type { InspectorProps } from "./types";
import limits from "../../config/limits";
import { useState, type FormEvent } from "react";
import { sliderLabels } from "../../defaults";
import type { Sliders } from "../../types";
export function MindTab({ agent, onUpdate }: InspectorProps) {
  const [newTrait, setNewTrait] = useState("");
  function addTrait(event: FormEvent) { event.preventDefault(); if (newTrait.trim() && agent.traits.length < limits.agent.traitsMax) { onUpdate({ traits: [...agent.traits, newTrait.trim()] }); setNewTrait(""); } }
  return <div className="sheet-body">
      <label className="field"><span>世界观 / 判断原则</span><textarea className="tall" maxLength={limits.agent.worldviewMax} value={agent.worldview} onChange={(event) => onUpdate({ worldview: event.target.value })} /></label>
      <div className="sliders">{(Object.keys(sliderLabels) as (keyof Sliders)[]).map((key) => <label className="slider" key={key}>
        <span>{sliderLabels[key]}<b>{agent.sliders[key]}</b></span>
        <input type="range" min="0" max="100" value={agent.sliders[key]} onChange={(event) => onUpdate({ sliders: { ...agent.sliders, [key]: Number(event.target.value) } })} />
      </label>)}</div>
      <div className="traits">
        <span>核心特质</span>
        <div className="trait-chips">{agent.traits.map((trait) => <button key={trait} type="button" onClick={() => onUpdate({ traits: agent.traits.filter((item) => item !== trait) })} aria-label={`移除特质 ${trait}`}>{trait} ×</button>)}</div>
        <form onSubmit={addTrait}>
          <input placeholder="添加一个特质" value={newTrait} onChange={(event) => setNewTrait(event.target.value)} aria-label="添加一个特质" />
          <button type="submit" disabled={!newTrait.trim() || agent.traits.length >= limits.agent.traitsMax}>添加</button>
        </form>
      </div>
    </div>;
}
