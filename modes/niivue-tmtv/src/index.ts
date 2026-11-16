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
    displayName: 'NiiVue TMTV (preview)',
    routes: modeInstance.routes.map(route => ({ ...route, path: routeName })),
    // Offered only where the OHIF demo mode is: PT and CT together, as OHIF's TMTV mode (modeModalities [['PT', 'CT']]).
    isValidMode: ({ modalities, study }) => {
      const list = modalities.split('\\')
      // OHIF's TMTV also excludes SM and two demo studies (the 4D one by MRN).
      const excluded =
        list.includes('SM') ||
        study.mrn === 'M1' ||
        study.studyInstanceUid === '1.3.6.1.4.1.12842.1.1.14.3.20220915.105557.468.2963630849'
      return { valid: !excluded && list.includes('PT') && list.includes('CT'), description: 'TMTV needs PT and CT' }
    },
  },
}
