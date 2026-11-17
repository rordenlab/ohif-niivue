// D1 segmentation (M8): OHIF's segmentation mode (labelmap toolbox and panel,
// its tool groups, mnGrid protocol) on NiiVue panes. nv-ohif maps the labelmap
// tools onto NiiVue's drawing and answers the panel's segmentation commands.
import viewer, { modeInstance } from '@ohif/mode-niivue-viewer'
import { cornerstone, ohif } from '@ohif/mode-basic'
import { modeInstance as segmentation } from '@ohif/mode-segmentation'

const id = '@ohif/mode-niivue-segmentation'
const routeName = 'niivue-segmentation'

export default {
  ...viewer,
  id,
  modeInstance: {
    ...modeInstance,
    id,
    routeName,
    displayName: 'NiiVue Segmentation',
    routes: modeInstance.routes.map(route => ({
      ...route,
      path: routeName,
      layoutInstance: {
        ...route.layoutInstance,
        props: {
          ...route.layoutInstance.props,
          leftPanels: [ohif.thumbnailList],
          // ponytail: no contour panel; contour tools are an M8 gap (scorecard D1-21).
          rightPanels: [cornerstone.labelMapSegmentationPanel],
        },
      },
    })),
    initToolGroups: segmentation.initToolGroups,
    hangingProtocol: segmentation.hangingProtocol,
    toolbarButtons: [...segmentation.toolbarButtons, { $reference: 'niivue.toolbarButtons' }],
    toolbarSections: [
      ...segmentation.toolbarSections,
      { $reference: 'niivue.toolbarSections' },
      {
        // NiiVue's capture and crosshair replace cornerstone's, as in niivue-viewer.
        primary: [
          'WindowLevel',
          'Pan',
          'Zoom',
          'NiivueWindowLevel',
          'NiivueColormap',
          'NiivueCapture',
          'Layout',
          'NiivueCrosshair',
          'MoreTools',
        ],
      },
    ],
    // Offered only where the OHIF demo mode is: Any study with an image modality, as OHIF's segmentation mode (nonModeModalities SM, ECG, OT, DOC).
    isValidMode: ({ modalities }) => {
      const list = modalities.split('\\')
      return { valid: list.some(m => !['SM', 'ECG', 'OT', 'DOC'].includes(m)), description: 'Segmentation needs an image modality' }
    },
  },
}
