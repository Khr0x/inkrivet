import { Button } from "@inkrivet/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@inkrivet/ui/components/tooltip";
import type { ComponentProps } from "react";

/** Icon-only button: `label` is its name and its help. */
export const IconButton = ({ label, ...props }: ComponentProps<typeof Button> & { label: string }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <Button variant="ghost" size="icon" aria-label={label} {...props} />
    </TooltipTrigger>
    <TooltipContent>{label}</TooltipContent>
  </Tooltip>
);
