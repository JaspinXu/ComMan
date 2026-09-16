import type { Agent, Health, ToolManifest } from "../../types";
export type InspectorProps = {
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

