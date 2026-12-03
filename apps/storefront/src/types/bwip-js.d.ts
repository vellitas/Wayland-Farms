// bwip-js ships without bundled types for the default entry we import. We only
// use toCanvas() for the FNSKU Code 128 barcode, so a minimal shim is enough.
declare module "bwip-js" {
  const bwipjs: {
    toCanvas(canvas: HTMLCanvasElement, opts: Record<string, unknown>): HTMLCanvasElement;
  };
  export default bwipjs;
}
