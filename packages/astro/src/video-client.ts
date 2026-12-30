/** Plays in its place on the page instead of leaving it. */
export function playable(box: HTMLElement) {
  const { inkrivetVideo: player = "", loop, title = "" } = box.dataset;

  function play(src: string) {
    const frame = document.createElement("iframe");
    Object.assign(frame, {
      src,
      title,
      allow: "autoplay; encrypted-media; fullscreen; picture-in-picture",
      // YouTube does not play for a site that does not say which one it is.
      referrerPolicy: "strict-origin-when-cross-origin",
    });
    frame.style.cssText = "position:absolute;inset:0;width:100%;height:100%;border:0";
    box.replaceChildren(frame);
    return frame;
  }

  box.querySelector("a")?.addEventListener("click", (event) => {
    // In another tab, if that is what was asked for.
    if (event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    play(player).focus();
  });

  // Whoever asked for less movement decides when to play it.
  if (!loop || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const observer = new IntersectionObserver(
    (entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      observer.disconnect();
      // It may have been pressed already.
      if (!box.querySelector("iframe")) play(loop);
    },
    { threshold: 0.5 },
  );
  observer.observe(box);
}
