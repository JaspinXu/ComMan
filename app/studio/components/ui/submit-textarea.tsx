import type { ComponentProps } from "react";
import { useSubmitOnModEnter } from "../../hooks";
export function SubmitTextarea({ onKeyDown, ...props }: ComponentProps<"textarea">) {
  const submit = useSubmitOnModEnter();
  return <textarea {...props} onKeyDown={(event) => { onKeyDown?.(event); if (!event.defaultPrevented) submit(event); }} />;
}
