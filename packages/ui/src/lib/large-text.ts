/**
 * Marks `<html data-large-text>` while the text is larger than usual on a phone or tablet (issue 894).
 * The `large-text:` variant and the large-text styles in globals.css hang off it, so normal-size
 * layouts can't change. CSS can't ask this itself: a media query never sees the root font size.
 */
export function watchLargeText() {
  const root = document.documentElement;
  // 1rem wide, so it resizes whenever the text does.
  const probe = document.createElement("div");
  probe.setAttribute("aria-hidden", "true");
  probe.style.cssText = "position:absolute;top:0;width:1rem;height:0;visibility:hidden";
  document.body.append(probe);
  const update = () => {
    const rem = probe.offsetWidth;
    root.toggleAttribute("data-large-text", rem > 16 && root.clientWidth < 40 * rem);
  };
  new ResizeObserver(update).observe(probe);
  addEventListener("resize", update);
  update();
}
