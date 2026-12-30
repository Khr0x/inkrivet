import { SidebarMenuButton, useSidebar } from "@inkrivet/ui/components/sidebar";
import { cn } from "cn";
import type { ReactNode } from "react";
import { navigate } from "./route.ts";

interface NavLinkProps {
  path: string;
  active: boolean;
  title?: string;
  className?: string;
  children: ReactNode;
}

/** A place of the panel, in its sidebar. */
export function NavLink({ path, active, title, className, children }: NavLinkProps) {
  const { setOpenMobile } = useSidebar();
  return (
    <SidebarMenuButton
      asChild
      isActive={active}
      className={cn(
        "h-auto min-h-8 py-1.5 transition-colors hover:bg-sidebar-accent/60 data-[active=true]:font-normal",
        className,
      )}
    >
      <a
        href={path}
        title={title}
        aria-current={active || undefined}
        onClick={(event) => {
          // With a modifier key, let it open in another tab like any link.
          if (event.metaKey || event.ctrlKey || event.shiftKey) return;
          event.preventDefault();
          setOpenMobile(false);
          navigate(path);
        }}
      >
        {children}
      </a>
    </SidebarMenuButton>
  );
}
