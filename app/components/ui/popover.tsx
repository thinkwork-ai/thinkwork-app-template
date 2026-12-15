import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import * as React from "react";

import { cn } from "@/lib/utils";

const PopoverModalContext = React.createContext(false);

export function Popover({
  modal,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Root>) {
  return (
    <PopoverModalContext.Provider value={modal === true}>
      <PopoverPrimitive.Root data-slot="popover" modal={modal} {...props} />
    </PopoverModalContext.Provider>
  );
}

export function PopoverTrigger(
  props: React.ComponentProps<typeof PopoverPrimitive.Trigger>,
) {
  return <PopoverPrimitive.Trigger data-slot="popover-trigger" {...props} />;
}

export function PopoverContent({
  className,
  align = "center",
  side,
  sideOffset = 4,
  alignOffset,
  collisionPadding,
  container,
  anchor,
  ...props
}: React.ComponentProps<typeof PopoverPrimitive.Popup> & {
  align?: React.ComponentProps<typeof PopoverPrimitive.Positioner>["align"];
  side?: React.ComponentProps<typeof PopoverPrimitive.Positioner>["side"];
  sideOffset?: number;
  alignOffset?: number;
  collisionPadding?: number;
  container?: React.ComponentProps<typeof PopoverPrimitive.Portal>["container"];
  anchor?: React.ComponentProps<typeof PopoverPrimitive.Positioner>["anchor"];
}) {
  const modal = React.useContext(PopoverModalContext);
  return (
    <PopoverPrimitive.Portal container={container}>
      {modal ? (
        <PopoverPrimitive.Backdrop
          data-slot="popover-backdrop"
          className="fixed inset-0 z-50"
        />
      ) : null}
      <PopoverPrimitive.Positioner
        align={align}
        side={side}
        sideOffset={sideOffset}
        alignOffset={alignOffset}
        collisionPadding={collisionPadding}
        anchor={anchor}
        className="z-50"
      >
        <PopoverPrimitive.Popup
          data-slot="popover-content"
          className={cn(
            "z-50 flex w-72 origin-(--transform-origin) flex-col gap-2.5 rounded-lg bg-popover p-2.5 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100",
            className,
          )}
          {...props}
        />
      </PopoverPrimitive.Positioner>
    </PopoverPrimitive.Portal>
  );
}
