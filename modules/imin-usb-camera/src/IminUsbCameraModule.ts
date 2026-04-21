import { NativeModule, requireNativeModule } from 'expo'

declare class IminUsbCameraModule extends NativeModule {
  getConnectedUsbDevices(): any[]
  getCamera2Devices(): any[]
  getMachineSN(): string
  getUsbBandwidthInfo(): any[]
  exportLogToFile(jsLogs: string): string
}

// This call loads the native module object from the JSI.
export default requireNativeModule<IminUsbCameraModule>('IminUsbCamera')
