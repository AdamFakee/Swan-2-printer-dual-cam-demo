import type { StyleProp, ViewStyle } from 'react-native'

export type CameraOpenEventPayload = {
  slot: number
  device: string
}

export type CameraErrorEventPayload = {
  slot?: number
  reason: string
}

export type FrameEventPayload = {
  slot: number
  data: string // base64 encoded
  width: number
  height: number
  format: string
}

export type IminUsbCameraViewProps = {
  style?: StyleProp<ViewStyle>
  cameraIndex: number
  isActive: boolean
  enableFrameCallback?: boolean
  onCameraOpen?: (event: { nativeEvent: CameraOpenEventPayload }) => void
  onCameraError?: (event: { nativeEvent: CameraErrorEventPayload }) => void
  onFrame?: (event: { nativeEvent: FrameEventPayload }) => void
}
