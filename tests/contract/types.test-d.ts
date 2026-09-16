import type { components } from "./openapi";
import type { Agent, CustomAttribute, Sliders, StudioSettings } from "../../app/studio/types";

type Assert<T extends true> = T;
type BothWays<A, B> = [A] extends [B] ? [B] extends [A] ? true : false : false;
// Pydantic documents defaults as optional input fields but always emits these
// collections/settings on output. Normalize only those documented defaults.
type ApiAgent = components["schemas"]["AgentConfig"];
type AgentResponse = Omit<ApiAgent, "traits" | "tools" | "customAttributes"> &
  Required<Pick<ApiAgent, "traits" | "tools" | "customAttributes">>;
export type AgentContract = Assert<BothWays<Agent, AgentResponse>>;
export type AttributeContract = Assert<BothWays<CustomAttribute, components["schemas"]["CustomAttribute"]>>;
export type SlidersContract = Assert<BothWays<Sliders, components["schemas"]["Sliders"]>>;
export type SettingsContract = Assert<BothWays<StudioSettings, Required<components["schemas"]["StudioSettings"]>>>;
