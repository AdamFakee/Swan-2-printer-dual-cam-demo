import { requireNativeModule } from 'expo-modules-core'

export type UsbDeviceInfo = {
  deviceName: string
  vid: number
  pid: number
  manufacturerName: string
  productName: string
  serialNumber: string
  interfaceCount: number
  deviceClass: number
}

export type Camera2DeviceInfo = {
  id: string
  facing: string // "FRONT" | "BACK" | "EXTERNAL (USB/ext)" | "UNKNOWN"
  hwLevel: string // "LEGACY" | "LIMITED" | "FULL" | "LEVEL_3" | "EXTERNAL"
  canOpen: boolean
  error?: string
}

export type BandwidthInfo = {
  name: string
  pid: number
  vid: number
  speed: string // "High", "Super", "Full", etc.
}

const IminUsbCameraModule = requireNativeModule('IminUsbCamera')

export function getConnectedUsbDevices(): UsbDeviceInfo[] {
  return IminUsbCameraModule.getConnectedUsbDevices()
}

/** Liệt kê tất cả camera theo Camera2 API — dùng để debug VisionCamera */
export function getCamera2Devices(): Camera2DeviceInfo[] {
  return IminUsbCameraModule.getCamera2Devices()
}

/** Lấy Serial Number của máy iMin */
export function getMachineSN(): string {
  return IminUsbCameraModule.getMachineSN()
}

/** Lấy thông tin tốc độ kết nối của camera USB */
export function getUsbBandwidthInfo(): BandwidthInfo[] {
  return IminUsbCameraModule.getUsbBandwidthInfo()
}

/** Xuất log hệ thống và app log ra file văn bản (.txt) */
export function exportLogToFile(jsLogs: string): string {
  return IminUsbCameraModule.exportLogToFile(jsLogs)
}

// ── LogTracker Helper ────────────────────────────────────────────────────────

class LogTracker {
  private logs: string[] = []
  private maxLogs = 500
  private originalLog = console.log
  private originalWarn = console.warn
  private originalError = console.error

  start() {
    console.log = (...args) => {
      this.addLog('INFO', args)
      this.originalLog(...args)
    }
    console.warn = (...args) => {
      this.addLog('WARN', args)
      this.originalWarn(...args)
    }
    console.error = (...args) => {
      this.addLog('ERROR', args)
      this.originalError(...args)
    }
    console.log('[LogTracker] Started tracking logs...')
  }

  private addLog(level: string, args: any[]) {
    const time = new Date().toLocaleTimeString()
    const msg = args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ')
    const logEntry = `[${time}] [${level}] ${msg}`
    this.logs.push(logEntry)
    if (this.logs.length > this.maxLogs) this.logs.shift()
  }

  getLogs() {
    return this.logs.join('\n')
  }

  clear() {
    this.logs = []
  }
}

export const logTracker = new LogTracker()

export { default as IminUsbCameraView } from './src/IminUsbCameraView'
export * from './src/IminUsbCamera.types'

export default IminUsbCameraModule
