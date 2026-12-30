/** Its images open over the page instead of leaving it. */
export function enlargeable(box: HTMLElement) {
  // It is not on the page until it has something to show.
  const content = box.querySelector("template")!.content;
  const dialog = content.querySelector("dialog")!;
  const [large, words] = [dialog.querySelector("img")!, dialog.querySelector("p")!];
  const links = [...box.querySelectorAll("a")].filter((link) => link.querySelector("img"));
  let current = 0;

  function show(index: number) {
    current = (index + links.length) % links.length;
    const link = links[current]!;
    // Without the previous one while this one arrives.
    large.removeAttribute("src");
    large.src = link.href;
    large.alt = link.querySelector("img")!.alt;
    const place = links.length > 1 ? `${current + 1} ${dialog.dataset.of} ${links.length}` : "";
    words.textContent = [link.dataset.caption, place].filter(Boolean).join(" · ");
  }

  for (const [index, link] of links.entries()) {
    link.setAttribute("aria-haspopup", "dialog");
    link.addEventListener("click", (event) => {
      // In another tab, if that is what was asked for.
      if (event.metaKey || event.ctrlKey || event.shiftKey) return;
      event.preventDefault();
      show(index);
      box.append(dialog);
      dialog.showModal();
    });
  }
  for (const button of dialog.querySelectorAll<HTMLElement>("[data-by]")) {
    button.hidden = links.length < 2;
    button.addEventListener("click", () => show(current + Number(button.dataset.by)));
  }
  dialog.addEventListener("click", ({ target }) => {
    // Also around the image: that is the page behind.
    if (target === dialog || (target as Element).closest("[data-close]")) dialog.close();
  });
  dialog.addEventListener("keydown", ({ key }) => {
    if (key === "ArrowLeft") show(current - 1);
    if (key === "ArrowRight") show(current + 1);
  });
}
