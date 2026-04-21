import * as React from 'react'

import { IminUsbCameraViewProps } from './IminUsbCamera.types'

export default function IminUsbCameraView(props: IminUsbCameraViewProps) {
  return (
    <div>
      <iframe
        style={{ flex: 1 }}
        src={props.url}
        onLoad={() => props.onLoad({ nativeEvent: { url: props.url } })}
      />
    </div>
  )
}
