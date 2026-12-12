import { call, inTauri } from "./collector";

export async function writePNG(render: () => Promise<Blob>): Promise<boolean> {
  let resolved: Blob;
  try {
    resolved = await render();
  } catch (err) {
    console.error("Failed to render share image:", err);
    return false;
  }

  if (inTauri) {
    try {
      const pngBytes = Array.from(new Uint8Array(await resolved.arrayBuffer()));
      await call("copy_png_to_clipboard", { pngBytes });
      return true;
    } catch (err) {
      console.error("Native clipboard image write failed:", err);
    }
  }

  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) return false;
  try {
    await navigator.clipboard.write([new ClipboardItem({ "image/png": resolved })]);
    return true;
  } catch (err) {
    console.error("Web clipboard image write failed:", err);
    return false;
  }
}
