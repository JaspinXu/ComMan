"use client";
import { ConnectedTopBar, ConnectedAgentRail, ConnectedCastStrip, ConnectedEnsemblePanel, ConnectedAgentInspector, ConnectedRunHistory, StudioDialogs } from "../../components/studio-connections";
import { useStudioUIContext } from "../../state/studio-provider";
import styles from "../../styles/shell.module.css";
import stage from "../../styles/agent-gallery.module.css";
export function StudioShell() {
 const { activeView }=useStudioUIContext();
 return <main className="app-shell">
  <ConnectedTopBar />
  {activeView === "studio" ? <section className={`workspace ${styles.scope}`}>
   <ConnectedAgentRail />
   <section className={`stage ${stage.scope}`}><ConnectedCastStrip /><ConnectedEnsemblePanel /></section>
   <ConnectedAgentInspector />
  </section> : <ConnectedRunHistory />}
  <StudioDialogs />
 </main>;
}
