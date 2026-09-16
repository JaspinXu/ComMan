"use client";
import { StudioProvider } from "./studio/state/studio-provider";
import { StudioShell } from "./studio/features/shell/studio-shell";
export default function Home() {
  return (
    <StudioProvider>
      <StudioShell />
    </StudioProvider>
  );
}
