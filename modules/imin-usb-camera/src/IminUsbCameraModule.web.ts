import { NativeModule, registerWebModule } from 'expo'

import { ChangeEventPayload } from './IminUsbCamera.types'

type IminUsbCameraModuleEvents = {
  onChange: (params: ChangeEventPayload) => void
}

class IminUsbCameraModule extends NativeModule<IminUsbCameraModuleEvents> {
  PI = Math.PI
  async setValueAsync(value: string): Promise<void> {
    this.emit('onChange', { value })
  }
  hello() {
    return 'Hello world! 👋'
  }
}

export default registerWebModule(IminUsbCameraModule, 'IminUsbCameraModule')
