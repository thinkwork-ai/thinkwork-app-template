import { IconLoader2 } from "@tabler/icons-react";
import * as React from "react";

import { cn } from "@/lib/utils";

export function Spinner({
  className,
  "aria-hidden": ariaHidden,
  ...props
}: React.ComponentProps<typeof IconLoader2>) {
  const hidden = ariaHidden === true || ariaHidden === "true";
  return (
    <IconLoader2
      data-slot="spinner"
      {...(hidden
        ? { "aria-hidden": true }
        : { role: "status", "aria-label": "Loading" })}
      size={16}
      className={cn("animate-spin motion-reduce:animate-none", className)}
      {...props}
    />
  );
}
