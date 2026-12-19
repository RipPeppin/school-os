export default async (el, url) => {
  const v = Object.assign(document.createElement("video"), { controls: true, playsInline: true, muted: true, preload: "auto", src: url });
  el.append(v);
  await new Promise((ok, no) => {
    v.requestVideoFrameCallback(ok);
    v.onerror = () => no(v.error?.message);
  });
};
