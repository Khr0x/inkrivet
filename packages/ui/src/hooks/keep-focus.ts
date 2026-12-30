/**
 * For `onCloseAutoFocus`: once closed, the focus goes back to where it was, unless something
 * else was already pressed. Without this, the menu that was just opened would close.
 */
export const keepFocus = (handler?: (event: Event) => void) => (event: Event) => {
  const taken = document.activeElement !== document.body;
  handler?.(event);
  if (taken) event.preventDefault();
};
