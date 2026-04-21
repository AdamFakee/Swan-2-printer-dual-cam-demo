import { requireNativeView } from 'expo'
import * as React from 'react'

import { IminUsbCameraViewProps } from './IminUsbCamera.types'

const NativeView: React.ComponentType<IminUsbCameraViewProps> = requireNativeView('IminUsbCamera')

export default function IminUsbCameraView(props: IminUsbCameraViewProps) {
  return <NativeView {...props} />
}
