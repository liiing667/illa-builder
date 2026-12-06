export interface DeployResp {
  version: number
  releaseVersion: number
  mainlineVersion: number
  checkpointId?: string
  snapshotFingerprint?: string
  cacheInvalidated?: boolean
}

export interface DeployCheckpointRequest {
  checkpointId: string
  snapshotFingerprint: string
  frozenAt: string
  targetPublicVersion: number
}
