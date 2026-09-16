import Image from "next/image";
import type { ReactNode } from "react";
import { portraitSource } from "../../api";
import type { AgentIdentity } from "../../types";
type Props = { agent: Pick<AgentIdentity, "portraitUrl">; className?: string; alt: string; width: number; height: number; sizes: string; fallback: ReactNode };
export function AgentPortrait({ agent, fallback, ...props }: Props) {
  const source = portraitSource(agent);
  return source ? <Image {...props} src={source} unoptimized={!source.startsWith("/agent-images/")} /> : fallback;
}
