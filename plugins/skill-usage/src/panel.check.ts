import { defineCheck, hostError } from 'orca/testing'
import { EMPTY, FILLED } from './fixture'

const fail = () => {
  throw hostError('unavailable', 'worker 沒有回應')
}

export default defineCheck({
  empty: { requests: { 'usage.get': EMPTY, 'usage.scan': EMPTY } },
  filled: { requests: { 'usage.get': FILLED, 'usage.scan': FILLED } },
  stats: {
    requests: { 'usage.get': FILLED, 'usage.scan': FILLED },
    persisted: { plugin: { tab: 'stats' } }
  },
  partial: { requests: { 'usage.get': FILLED, 'usage.scan': { ...FILLED, failedFiles: 2 } } },
  failed: { requests: { 'usage.get': EMPTY, 'usage.scan': fail } }
})
