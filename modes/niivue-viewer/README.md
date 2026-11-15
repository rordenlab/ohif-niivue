# OHIF mode for NiiVue

Renders image series with [NiiVue](https://github.com/niivue/niivue) through the
[`@niivue/nv-ohif`](https://www.npmjs.com/package/@niivue/nv-ohif) extension.

- Volumes (CT, MR, PT and other stack display sets) open in the NiiVue viewport:
  multiplanar, 3D render, clip planes, colormaps and measurements.
- Whole-slide images (SM) open in NiiVue's tiled slide viewer instead of
  Cornerstone's.
- Video, ECG, SR, PDF, SEG, parametric map and RT keep their usual viewports.

The mode extends `@ohif/mode-basic` and leaves the other modes unchanged. The
extension is registered with `"default": false`, so it is loaded only when this
mode is entered.

See the [user guide](../../platform/docs/docs/user-guide/niivue-mode.md).

## License
MIT
