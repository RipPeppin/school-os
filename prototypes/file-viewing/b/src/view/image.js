export default async (el, url) => {
  const img = new Image();
  img.alt = "Shared image"; // the real app must carry the uploader's description
  img.src = url;
  el.append(img);
  await img.decode();
};
