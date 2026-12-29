import {
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { EllipsisIcon } from "lucide-react";
import { Button } from "@school-os/ui/components/button";
import {
  createMenuController,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@school-os/ui/components/dropdown-menu";
import { cn } from "@school-os/ui/lib/utils";
import { touchSizes } from "./parts.tsx";

const selectionIn = (element: Element) => {
  const selection = window.getSelection();
  return selection && !selection.isCollapsed && selection.containsNode(element, true)
    ? selection
    : null;
};

export function useActionMenu() {
  const [controller] = useState(() => createMenuController());
  const button = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  // Whether the person had selected text before this press. A long press on a phone, and a right-click
  // in Safari, select a word themselves before the menu is asked for.
  const selectedBefore = useRef(false);
  const openAt = (anchor: { x: number; y: number } | HTMLElement, focus?: HTMLElement) => {
    if (controller.isOpen()) return;
    returnTo.current = focus ?? button.current;
    void controller.open({ anchor, focus: "first" });
  };
  /** Opens at the pointer, unless the person selected this text: then the browser's menu stays. */
  const openAtPointer = (point: { x: number; y: number }, element: Element) => {
    const selection = selectionIn(element);
    if (selection && selectedBefore.current) return false;
    selection?.removeAllRanges();
    openAt(point);
    return true;
  };
  return {
    controller,
    button,
    openAtPointer,
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      selectedBefore.current = selectionIn(event.currentTarget) !== null;
    },
    buttonPressed: () => {
      returnTo.current = button.current;
    },
    finalFocus: () => returnTo.current ?? button.current,
    onContextMenu: (event: MouseEvent<HTMLElement>) => {
      if (
        event.defaultPrevented ||
        !(event.target instanceof Element) ||
        !event.currentTarget.contains(event.target) ||
        event.target.closest("a,input,textarea,select,video,audio,[contenteditable],[role=menu]") ||
        !openAtPointer({ x: event.clientX, y: event.clientY }, event.currentTarget)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
    },
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (
        event.defaultPrevented ||
        !(event.target instanceof HTMLElement) ||
        !event.currentTarget.contains(event.target) ||
        (event.key !== "ContextMenu" && !(event.shiftKey && event.key === "F10"))
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      openAt(event.target, event.target);
    },
  };
}

export type MenuAction = false | null | undefined | { label: string; run: () => void };

export function MessageMenu({
  label,
  actions,
  menu,
  top,
  onOpenChange,
  describedBy,
}: {
  label: string;
  actions: MenuAction[];
  menu?: ReturnType<typeof useActionMenu> | undefined;
  top?: ReactNode;
  onOpenChange?: ((open: boolean) => void) | undefined;
  describedBy?: string | undefined;
}) {
  return (
    <DropdownMenu
      {...(menu && { controller: menu.controller })}
      {...(onOpenChange && { onOpenChange })}
      loop
    >
      <DropdownMenuTrigger
        render={
          <Button
            ref={menu?.button}
            size="icon"
            variant="ghost"
            className="[@media(hover:none)]:size-11"
            aria-label={label}
            aria-describedby={describedBy}
            title={label}
          />
        }
        onClick={menu?.buttonPressed}
      >
        <EllipsisIcon aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        {...(menu && { finalFocus: menu.finalFocus })}
        // Outside its row: the browser closes a menu whose row moves up or down the list.
        container={document.body}
        align={menu ? "start" : "end"}
        className={cn("w-60", touchSizes)}
        // On Windows the menu key asks for the browser's menu on key up, when focus is already in here.
        onContextMenu={(event) => event.preventDefault()}
      >
        {top}
        <DropdownMenuGroup>
          {actions.map(
            (item) =>
              item && (
                <DropdownMenuItem key={item.label} onSelect={item.run}>
                  {item.label}
                </DropdownMenuItem>
              ),
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
