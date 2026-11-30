// Generated from Viewers platform/app/public/config/default.js (f4a15ef911):
// same data source options, roots pointed at scripts/serve.mjs.
/** @type {AppTypes.Config} */

// Secure, minimal default configuration.
//
// This is what a plain production build with no APP_CONFIG produces, so it is
// deliberately locked down:
//   - The local file data source (`dicomlocal`) and the runtime `?url=` sources
//     (`dicomjson`, `dicomwebproxy`) are NOT enabled — they widen the attack
//     surface of a default deployment.
//   - `?customization=` URL loading is OFF: no `customizationUrlPrefixes` are
//     configured, so any `?customization=` value is rejected (and aborts boot
//     rather than silently loading).
//   - `dangerouslyUseDynamicConfig` (the `configUrl` query parameter) is off.
//
// It does not need to "just work" untouched — point the data source below at
// your own DICOMweb server. For a fully-featured setup with every data source
// and customization loading enabled, see config/dev.js (local development) and
// config/netlify.js (the public demo deploy).
//
// Rig departures from that default: `?customization=` loads OHIF's bundled
// files (prefix `./customizations/`, for seg.mjs's reference route); a second,
// fixed, read-only source `idc` (IDC's public DICOMweb proxy, opt-in per URL,
// quota'd: interactive use only); and the `/datasources` page listing both.
const IDC_PROXY =
  'https://proxy.imaging.datacommons.cancer.gov/current/viewer-only-no-downloads-see-tinyurl-dot-com-slash-3j3d9jyp/dicomWeb'

// The public build (scripts/pages.sh): IDC only, no study list (the proxy is
// quota'd) and no URL customizations, as IDC's own OHIF.
const IS_PUBLIC = /^\/ohif-niivue\//.test(window.PUBLIC_URL)

window.config = {
  name: 'niivue4ohif',
  // OHIF under PUBLIC_URL (scripts/dev.sh: /ohif/, with the rig's landing page at /).
  routerBasename:
    window.PUBLIC_URL && window.PUBLIC_URL !== '/'
      ? window.PUBLIC_URL.replace(/\/$/, '')
      : null,
  // whiteLabeling: {},
  extensions: [],
  modes: [],
  // /datasources: a page listing the data sources (local mirror, IDC).
  customizationService: IS_PUBLIC ? [] : ['@ohif/extension-default.customizationModule.datasources'],

  // --- URL-driven customizations (?customization=) ----------------------------
  // OFF by default. To allow loading customization data files from the URL, set
  // `customizationUrlPrefixes` to a map of allowed prefixes. The `default` prefix
  // (no slashes) is used for values with no leading slash; every other prefix
  // must start AND end with a slash and is matched against the leading
  // `/segment/` of the value. Files are fetched and parsed as JSONC data — they
  // are never executed. Example (left disabled here on purpose):
  //
  // customizationUrlPrefixes: {
  //   default: './customizations/',                       // ?customization=tools/ctPresets
  //   '/remote/': 'https://cdn.example.com/ohif-custom/', // ?customization=/remote/siteA
  // },
  // The rig serves OHIF's bundled customizations only: seg.mjs compares the NiiVue
  // viewer with /viewer?customization=segmentation/segmentationEditing.
  customizationUrlPrefixes: IS_PUBLIC ? undefined : { default: './customizations/' },
  // ----------------------------------------------------------------------------

  // --- Native ("next") Generic Viewport --------------------------------------
  // OFF by default. Set `enabled: true` (or pass ?useNextViewports=true in the
  // URL) to drive viewports through cornerstone's native GenericViewport
  // ("next") API instead of the legacy Stack/Volume viewport classes.
  genericViewports: {
    enabled: false,
    // Render backend selection: 'cpu' | 'webgl' | 'auto' | a backend id
    // registered via cornerstone's registerRenderBackend (e.g. a webgpu
    // backend), or a map with per-viewport-type overrides, e.g.
    // { default: 'webgl', orthographic: 'cpu' }. The matching URL params take
    // precedence per-session: ?viewportRendering=cpu and
    // ?orthographic.viewportRendering=cpu.
    // viewportRendering: 'auto',
  },
  // ----------------------------------------------------------------------------
  showStudyList: !IS_PUBLIC,
  // Pages loaded at .../idc open SEG, RTSTRUCT and SR without asking, as IDC's
  // own OHIF; the local mirror's specs test the prompts. Fixed at page load.
  disableConfirmationPrompts: IS_PUBLIC || /\/idc\/?$/.test(window.location.pathname),
  // rig: keep screenshots clear; the public build keeps OHIF's notice.
  investigationalUseDialog: IS_PUBLIC ? undefined : { option: 'never' },
  // some windows systems have issues with more than 3 web workers
  maxNumberOfWebWorkers: 3,
  // below flag is for performance reasons, but it might not work for all servers
  showWarningMessageForCrossOrigin: true,
  showCPUFallbackMessage: true,
  showLoadingIndicator: true,
  experimentalStudyBrowserSort: false,
  strictZSpacingForVolumeViewport: true,
  groupEnabledModesFirst: true,
  allowMultiSelectExport: false,
  maxNumRequests: {
    interaction: 100,
    thumbnail: 5,
    // Prefetch number is dependent on the http protocol. For http 2 or
    // above, the number of requests can be go a lot higher.
    prefetch: 25,
  },
  showErrorDetails: 'always', // 'always', 'dev', 'production'
  // `dangerouslyUseDynamicConfig` (load configuration from a `configUrl` query
  // parameter) is intentionally left OFF in the secure default build. See
  // config/dev.js for the documented shape.
  defaultDataSourceName: IS_PUBLIC ? 'idc' : 'ohif',
  dataSources: [
    {
      // Read-only public demo server. Replace with your own DICOMweb server.
      namespace: '@ohif/extension-default.dataSourcesModule.dicomweb',
      sourceName: 'ohif',
      configuration: {
        friendlyName: 'niivue4ohif local mirror',
        name: 'aws',
        wadoUriRoot: 'http://localhost:5050/dicomweb',
        qidoRoot: 'http://localhost:5050/dicomweb',
        wadoRoot: 'http://localhost:5050/dicomweb',
        qidoSupportsIncludeField: false,
        imageRendering: 'wadors',
        thumbnailRendering: 'thumbnail',
        thumbnailRequestStrategy: 'fetch',
        enableStudyLazyLoad: true,
        supportsFuzzyMatching: false,
        supportsWildcard: true,
        staticWado: true,
        // Multiframe SEG loads fetch the whole instance as a single Part 10
        // object by default and wait for it: the per-frame endpoint is
        // efficient, but SEG frames are so small and numerous that one bulk
        // fetch beats hundreds of tiny requests. Per-frame loading is the
        // exception — set loadMultiframeAsPart10: false here to force it.
        singlepart: 'bulkdata,video',
        bulkDataURI: {
          enabled: true,
          relativeResolution: 'studies',
          transform: url => url.replace('/pixeldata.mp4', '/rendered'),
        },
        omitQuotationForMultipartRequest: true,
      },
    },

    {
      // Imaging Data Commons' public DICOMweb proxy, as IDC's own OHIF
      // (viewer.imaging.datacommons.cancer.gov/v3/app-config.js). Opt in per
      // URL: ?datasources=idc (study list, or with ?StudyInstanceUIDs= on a
      // route). Online, interactive use only: the proxy is quota'd
      // ("viewer-only, no downloads"); bulk data belongs on IDC's S3 buckets.
      namespace: '@ohif/extension-default.dataSourcesModule.dicomweb',
      sourceName: 'idc',
      configuration: {
        friendlyName: 'Imaging Data Commons (DICOMweb proxy)',
        name: 'idc',
        wadoUriRoot: IDC_PROXY,
        qidoRoot: IDC_PROXY,
        wadoRoot: IDC_PROXY,
        qidoSupportsIncludeField: false,
        supportsReject: false,
        imageRendering: 'wadors',
        thumbnailRendering: 'wadors',
        enableStudyLazyLoad: true,
        supportsFuzzyMatching: false,
        supportsWildcard: false,
        staticWado: true,
        singlepart: 'bulkdata,video',
        omitQuotationForMultipartRequest: true,
        bulkDataURI: { enabled: false },
      },
    },

    // The following data sources are intentionally NOT enabled in the secure
    // default because they broaden the attack surface of a default deployment.
    // Enable them only in a deployment you control (see config/dev.js):
    //   - dicomlocal:    loads DICOM files from the user's machine.
    //   - dicomjson:     loads metadata from an arbitrary `?url=` (gate with
    //                    `dangerouslyAllowedOriginsForAuthenticatedEnvironments`).
    //   - dicomwebproxy: delegating proxy driven by `?url=`.
  ].filter(source => !IS_PUBLIC || source.sourceName === 'idc'),
  httpErrorHandler: error => {
    // This is 429 when rejected from the public idc sandbox too often.
    console.warn(error.status);

    // Could use services manager here to bring up a dialog/modal if needed.
    console.warn('test, navigate to https://ohif.org/');
  },
};
