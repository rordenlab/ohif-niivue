// Declared-gap stub: the generic NiiVue viewer under this demo's route until
// its milestone (D6 TMTV (M6)) gives it the demo's own layout and tools.
import viewer, { modeInstance } from '@ohif/mode-niivue-viewer'

const id = '@ohif/mode-niivue-tmtv'
const routeName = 'niivue-tmtv'

export default {
  ...viewer,
  id,
  modeInstance: {
    ...modeInstance,
    id,
    routeName,
    displayName: 'NiiVue D6 TMTV (stub)',
    routes: modeInstance.routes.map(route => ({ ...route, path: routeName })),
  },
}
