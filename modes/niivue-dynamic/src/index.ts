// Declared-gap stub: the generic NiiVue viewer under this demo's route until
// its milestone (D2 4D (M7)) gives it the demo's own layout and tools.
import viewer, { modeInstance } from '@ohif/mode-niivue-viewer'

const id = '@ohif/mode-niivue-dynamic'
const routeName = 'niivue-dynamic'

export default {
  ...viewer,
  id,
  modeInstance: {
    ...modeInstance,
    id,
    routeName,
    displayName: 'NiiVue 4D (preview)',
    routes: modeInstance.routes.map(route => ({ ...route, path: routeName })),
    // Offered only where the OHIF demo mode is: OHIF's own 4D test (preclinical-4d checks the demo study's MRN).
    isValidMode: ({ study }) => ({ valid: study.mrn === 'M1', description: 'Only for 4D PET/CT studies' }),
  },
}
