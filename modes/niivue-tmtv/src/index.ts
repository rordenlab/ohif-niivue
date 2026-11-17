// OHIF's TMTV display on NiiVue panes: its own hanging protocol (4 stages,
// fusion, inverted PT, MIP) and tool groups, over the NiiVue viewer's layout.
import { classes } from '@ohif/core'
import { initToolGroups as tmtvToolGroups } from '@ohif/mode-tmtv'
import viewer, { modeInstance } from '@ohif/mode-niivue-viewer'

const id = '@ohif/mode-niivue-tmtv'
const routeName = 'niivue-tmtv'

// As OHIF's TMTV mode: the PT window is WW 5 / WC 2.5 only when SUV scaling exists.
function onModeEnter(ctx) {
  modeInstance.onModeEnter.call(this, ctx)
  ctx.servicesManager.services.hangingProtocolService.addCustomAttribute(
    'getPTVOIRange',
    'get PT VOI based on corrected or not',
    displaySets => {
      const pt = displaySets.find(ds => ds.Modality === 'PT')
      const imageId = pt?.images?.[0]?.imageId
      if (imageId && classes.MetadataProvider.get('scalingModule', imageId)?.suvbw)
        return { windowWidth: 5, windowCenter: 2.5 }
    }
  )
}

export default {
  ...viewer,
  id,
  modeInstance: {
    ...modeInstance,
    id,
    routeName,
    displayName: 'NiiVue TMTV (preview)',
    // TMTV opens with the series list closed, as OHIF's (the 3x4 grid needs the width).
    routes: modeInstance.routes.map(route => ({
      ...route,
      path: routeName,
      layoutInstance: {
        ...route.layoutInstance,
        props: {
          ...route.layoutInstance.props,
          leftPanelClosed: true,
          // OHIF's patient/dose editor; nv-ohif reloads PT panes on its invalidation.
          rightPanels: [
            ...route.layoutInstance.props.rightPanels,
            '@ohif/extension-tmtv.panelModule.petSUV',
          ],
        },
      },
    })),
    extensions: { ...modeInstance.extensions, '@ohif/extension-tmtv': '^3.0.0' },
    hangingProtocol: '@ohif/extension-tmtv.hangingProtocolModule.ptCT',
    // ctToolGroup, ptToolGroup, fusionToolGroup, mipToolGroup the protocol names.
    initToolGroups: tmtvToolGroups,
    onModeEnter,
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
