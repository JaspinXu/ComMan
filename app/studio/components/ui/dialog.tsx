import styles from "../../styles/dialogs.module.css";
import controls from "../../styles/controls.module.css";
import type { ReactNode, Ref } from "react";
import { useDialogBehaviour } from "../../hooks";
type Props = { children: ReactNode; labelledBy: string; onClose: () => void; dismissOnBackdrop?: boolean; className?: string; overlayClassName?: string; role?: "dialog" | "alertdialog" };
export function Dialog({ children, labelledBy, onClose, dismissOnBackdrop = true, className = "", overlayClassName = "", role = "dialog" }: Props) {
  const ref = useDialogBehaviour(onClose);
  return <div className={`overlay ${styles.scope} ${controls.scope} ${overlayClassName}`.trim()}>
    {dismissOnBackdrop && <button type="button" className="overlay-dismiss" tabIndex={-1} aria-hidden="true" onClick={onClose} />}
    <section className={`dialog ${className}`.trim()} role={role} aria-modal="true" aria-labelledby={labelledBy} ref={ref as Ref<HTMLElement>}>{children}</section>
  </div>;
}
