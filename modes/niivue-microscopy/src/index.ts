// Declared-gap stub: the generic NiiVue viewer under this demo's route until
// its milestone (D7 microscopy (M3)) gives it the demo's own layout and tools.
import viewer, { modeInstance } from '@ohif/mode-niivue-viewer'

const id = '@ohif/mode-niivue-microscopy'
const routeName = 'niivue-microscopy'

export default {
  ...viewer,
  id,
  modeInstance: {
    ...modeInstance,
    id,
    routeName,
    displayName: 'NiiVue Microscopy (preview)',
    routes: modeInstance.routes.map(route => ({ ...route, path: routeName })),
    // Offered only where the OHIF demo mode is: SM only, as OHIF's microscopy mode.
    isValidMode: ({ modalities }) => {
      const list = modalities.split('\\')
      return { valid: list.includes('SM'), description: 'Microscopy needs the SM modality' }
    },
  },
}
