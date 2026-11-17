// OHIF's 4D display (preclinical-4d) on NiiVue panes: its hanging protocol
// (default4D: PT 2hot slices, CT, fusion; camera/VOI sync groups), its tool
// groups and workflow steps 1-2, cine auto-play at 24 fps, and nv-ohif's 4D
// panel in place of the cornerstone-cache one. Steps 3-4 (ROI, kinetics) are M10.
import viewer, { modeInstance } from '@ohif/mode-niivue-viewer'
// Relative: the rig copies this mode next to OHIF's in viewers/modes.
import initPreclinicalToolGroups from '../../preclinical-4d/src/initToolGroups'
import preclinicalButtons from '../../preclinical-4d/src/toolbarButtons'

const id = '@ohif/mode-niivue-dynamic'
const routeName = 'niivue-dynamic'
const nvPanel = '@niivue/nv-ohif.panelModule.dynamic-volume'

// As preclinical-4d's getDefaultButtons; NiivueCrosshair stands in for Crosshairs.
const toolbarButtons = [
  { buttonSection: 'primary', buttons: ['MeasurementTools', 'Zoom', 'WindowLevel', 'NiivueCrosshair', 'Pan'] },
  { buttonSection: 'MeasurementTools', buttons: ['Length', 'Bidirectional', 'ArrowAnnotate', 'EllipticalROI'] },
]
const step = (id, name) => ({
  id,
  name,
  layout: { panels: { left: [[nvPanel]], right: [] } },
  toolbarButtons,
  hangingProtocol: { protocolId: 'default4D', stageId: id },
})
const steps = [step('dataPreparation', 'Data Preparation'), step('registration', 'Registration')]

function onModeEnter(ctx) {
  modeInstance.onModeEnter.call(this, ctx)
  const { toolbarService } = ctx.servicesManager.services
  // preclinical-4d's buttons: cornerstone's target the basic tool groups, not dynamic4D-*.
  const ids = toolbarButtons.flatMap(b => b.buttons)
  toolbarService.register(preclinicalButtons.filter(b => ids.includes(b.id) || b.id === 'ProgressDropdown'), true)
  toolbarService.updateSection(toolbarService.sections.secondary, ['ProgressDropdown'])
}

// After hanging-protocol matching, as OHIF's: steps may change the stage.
function onSetupRouteComplete({ servicesManager }) {
  const { workflowStepsService, cineService, viewportGridService } = servicesManager.services
  workflowStepsService.addWorkflowSteps(steps)
  workflowStepsService.setActiveWorkflowStep(steps[0].id)
  // OHIF auto-plays the active pane at 24 fps once its volume loads; NiiVue
  // panes start playing when their 4D series arrives. The protocol's panes
  // (not the route's first 'default' pane) are up at VIEWPORTS_READY.
  const { unsubscribe } = viewportGridService.subscribe(viewportGridService.EVENTS.VIEWPORTS_READY, () => {
    unsubscribe()
    cineService.setIsCineEnabled(true)
    cineService.setCine({ id: viewportGridService.getActiveViewportId(), isPlaying: true, frameRate: 24 })
  })
}

export default {
  ...viewer,
  id,
  modeInstance: {
    ...modeInstance,
    id,
    routeName,
    displayName: 'NiiVue 4D (preview)',
    routes: modeInstance.routes.map(route => ({
      ...route,
      path: routeName,
      layoutInstance: {
        ...route.layoutInstance,
        props: { ...route.layoutInstance.props, leftPanels: [nvPanel], rightPanels: [], rightPanelClosed: true },
      },
    })),
    extensions: { ...modeInstance.extensions, '@ohif/extension-cornerstone-dynamic-volume': '^3.0.0' },
    // Registered by cornerstone-dynamic-volume under its bare id, as preclinical-4d names it.
    hangingProtocol: 'default4D',
    // dynamic4D-pt, -ct, -fusion: the tool groups the protocol names.
    initToolGroups: ({ extensionManager, toolGroupService, commandsManager, servicesManager }) => {
      const { toolNames, Enums } = extensionManager.getModuleEntry(
        '@ohif/extension-cornerstone.utilityModule.tools'
      ).exports
      initPreclinicalToolGroups({ toolNames, Enums, toolGroupService, commandsManager, servicesManager })
    },
    onModeEnter,
    onSetupRouteComplete,
    // Offered only where the OHIF demo mode is: OHIF's own 4D test (preclinical-4d checks the demo study's MRN).
    isValidMode: ({ study }) => ({ valid: study.mrn === 'M1', description: 'Only for 4D PET/CT studies' }),
  },
}
