// Declared-gap stub: the generic NiiVue viewer under this demo's route until
// its milestone (D1 segmentation (M8)) gives it the demo's own layout and tools.
import viewer, { modeInstance } from '@ohif/mode-niivue-viewer'

const id = '@ohif/mode-niivue-segmentation'
const routeName = 'niivue-segmentation'

export default {
  ...viewer,
  id,
  modeInstance: {
    ...modeInstance,
    id,
    routeName,
    displayName: 'NiiVue Segmentation (preview)',
    routes: modeInstance.routes.map(route => ({ ...route, path: routeName })),
    // Offered only where the OHIF demo mode is: Any study with an image modality, as OHIF's segmentation mode (nonModeModalities SM, ECG, OT, DOC).
    isValidMode: ({ modalities }) => {
      const list = modalities.split('\\')
      return { valid: list.some(m => !['SM', 'ECG', 'OT', 'DOC'].includes(m)), description: 'Segmentation needs an image modality' }
    },
  },
}
