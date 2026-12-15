import { Combobox as ComboboxPrimitive } from "@base-ui/react/combobox";
import { IconCheck, IconSearch } from "@tabler/icons-react";
import * as React from "react";

import { cn } from "@/lib/utils";

import { Input } from "./input";

export const Combobox = ComboboxPrimitive.Root;

export function ComboboxTrigger(
  props: React.ComponentProps<typeof ComboboxPrimitive.Trigger>,
) {
  return <ComboboxPrimitive.Trigger data-slot="combobox-trigger" {...props} />;
}

export function ComboboxContent({
  className,
  align = "start",
  side,
  sideOffset = 4,
  collisionPadding,
  container,
  children,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.Popup> & {
  align?: React.ComponentProps<typeof ComboboxPrimitive.Positioner>["align"];
  side?: React.ComponentProps<typeof ComboboxPrimitive.Positioner>["side"];
  sideOffset?: number;
  collisionPadding?: number;
  container?: React.ComponentProps<
    typeof ComboboxPrimitive.Portal
  >["container"];
}) {
  return (
    <ComboboxPrimitive.Portal container={container}>
      <ComboboxPrimitive.Positioner
        align={align}
        side={side}
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className="z-50 outline-hidden"
      >
        <ComboboxPrimitive.Popup
          data-slot="combobox-content"
          className={cn(
            "flex w-72 max-w-(--available-width) origin-(--transform-origin) flex-col gap-2 rounded-lg bg-popover p-2 text-sm text-popover-foreground shadow-md ring-1 ring-foreground/10 outline-hidden duration-100",
            className,
          )}
          {...props}
        >
          {children}
        </ComboboxPrimitive.Popup>
      </ComboboxPrimitive.Positioner>
    </ComboboxPrimitive.Portal>
  );
}

export function ComboboxInput({
  className,
  variant = "inline",
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.Input> & {
  variant?: "inline" | "field";
}) {
  if (variant === "field") {
    return (
      <ComboboxPrimitive.Input
        data-slot="combobox-input"
        render={<Input />}
        className={className}
        {...props}
      />
    );
  }
  return (
    <span className="flex items-center gap-2 border-b px-1 pb-2">
      <IconSearch
        aria-hidden
        className="size-4 shrink-0 text-muted-foreground"
      />
      <ComboboxPrimitive.Input
        data-slot="combobox-input"
        className={cn(
          "h-7 w-full min-w-0 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm",
          className,
        )}
        {...props}
      />
    </span>
  );
}

export function ComboboxList({
  className,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.List>) {
  return (
    <ComboboxPrimitive.List
      data-slot="combobox-list"
      className={cn(
        "max-h-64 scroll-py-1 overflow-y-auto overscroll-contain data-empty:hidden",
        className,
      )}
      {...props}
    />
  );
}

export function ComboboxItem({
  className,
  children,
  indicator = true,
  ...props
}: React.ComponentProps<typeof ComboboxPrimitive.Item> & {
  indicator?: boolean;
}) {
  return (
    <ComboboxPrimitive.Item
      data-slot="combobox-item"
      className={cn(
        "relative flex w-full cursor-default items-center gap-2 rounded-md py-1.5 pr-8 pl-2 text-start text-sm outline-hidden select-none data-disabled:pointer-events-none data-disabled:opacity-50 data-highlighted:bg-accent data-highlighted:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      {children}
      {indicator ? (
        <ComboboxPrimitive.ItemIndicator
          render={<span />}
          className="pointer-events-none absolute right-2 flex size-4 items-center justify-center"
        >
          <IconCheck aria-hidden className="size-4" />
        </ComboboxPrimitive.ItemIndicator>
      ) : null}
    </ComboboxPrimitive.Item>
  );
}
