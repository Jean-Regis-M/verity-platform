/** The detector's readiness stage, read from the recorded academic evaluation rather than asserted. */
import validation from '../../../../data/benchmarks/academic_validation.json'

export const DETECTOR_STAGE = validation.stage
export const DETECTOR_STATUS = 'Experimental: not validated for academic writing'
export const DETECTOR_STATUS_DETAIL = `In a test on research abstracts (${validation.generated_at.slice(0, 10)}) the detector failed the criteria needed to call its scores calibrated. Scores are uncalibrated model output, not the likelihood that AI was used.`

export const STRENGTH: Record<string, string> = {
  elevated: 'Elevated',
  'no-strong-signal': 'Low',
  mixed: 'Moderate or inconclusive',
}
