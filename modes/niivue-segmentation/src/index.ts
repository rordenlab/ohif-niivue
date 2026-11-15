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
    displayName: 'NiiVue D1 segmentation (stub)',
    routes: modeInstance.routes.map(route => ({ ...route, path: routeName })),
  },
}
