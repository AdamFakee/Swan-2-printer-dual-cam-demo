import { AppHeader } from '@/shared/components/ui'
import { useIsFocused } from '@react-navigation/native'
import * as Network from 'expo-network'
import { useRouter } from 'expo-router'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  Constraint,
  useCameraDevices,
  useCameraPermission,
  Camera as VisionCamera,
} from 'react-native-vision-camera'

import {
  BandwidthInfo,
  Camera2DeviceInfo,
  exportLogToFile,
  getCamera2Devices,
  getConnectedUsbDevices,
  getMachineSN,
  getUsbBandwidthInfo,
  logTracker,
  UsbDeviceInfo,
} from '../../modules/imin-usb-camera'

// ─── Types ────────────────────────────────────────────────────────────────────
type DeviceStatus = 'idle' | 'active' | 'error' | 'incompatible'

// ─── Camera Slot ──────────────────────────────────────────────────────────────
function CameraSlot({
  device,
  label,
  isActive,
  mountKey,
  onCameraError,
}: {
  device: any
  label: string
  isActive: boolean
  mountKey: number
  onCameraError: (err: Error) => void
}) {
  const CameraComponent = VisionCamera

  if (!device) {
    return (
      <View style={styles.slotEmpty}>
        <Text style={styles.slotEmptyText}>Không có camera</Text>
      </View>
    )
  }

  const constraints: Constraint[] = [{ fps: 10 }, { pixelFormat: 'private' }, { binned: true }]

  return (
    <View
      style={[
        styles.slotContainer,
        { borderColor: isActive ? '#00ff00' : 'rgba(255,255,255,0.1)' },
      ]}
    >
      {/* Chỉ mount VisionCamera khi isActive — tránh conflict Camera2 */}
      {isActive && (
        <CameraComponent
          key={`cam-${device.id}-${mountKey}`}
          style={StyleSheet.absoluteFill}
          device={device}
          isActive={true}
          constraints={constraints}
          implementationMode="compatible"
          enableMultiCamSupport={true}
          onError={(err: Error) => {
            console.error(`[CameraSlot] fatal error on device ${device.id}:`, err)
            onCameraError(err)
          }}
        />
      )}

      <View style={styles.slotLabel}>
        <Text style={styles.slotLabelText}>{label}</Text>
        {!isActive && <Text style={styles.slotInactiveText}>Đã tắt</Text>}
      </View>
    </View>
  )
}

// ─── Main Screen ──────────────────────────────────────────────────────────────
export default function DualCameraManualScreen() {
  const router = useRouter()
  const isFocused = useIsFocused()
  const { hasPermission, requestPermission } = useCameraPermission()
  const devices = useCameraDevices()

  // ── Camera slot state ──
  const [slot1Index, setSlot1Index] = useState(0)
  const [slot2Index, setSlot2Index] = useState(1)
  const [activeSlots, setActiveSlots] = useState<Set<number>>(new Set())
  const [isReady, setIsReady] = useState(false)
  const [isTransitioning, setIsTransitioning] = useState(false)
  const [mountKeys, setMountKeys] = useState<{ [slot: number]: number }>({ 1: 0, 2: 0 })
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const hasAutoOpened = useRef(false)
  // Track which camera IDs have already failed → prevent retry
  const [failedDeviceIds, setFailedDeviceIds] = useState<Set<string>>(new Set())
  const [isConcurrentMode, setIsConcurrentMode] = useState(true)
  const [machineSN, setMachineSN] = useState('Checking...')
  const [bandwidths, setBandwidths] = useState<BandwidthInfo[]>([])
  const [displayLogs, setDisplayLogs] = useState('')

  // ── Diagnostic state ──
  const [usbList, setUsbList] = useState<UsbDeviceInfo[]>([])
  const [cam2List, setCam2List] = useState<Camera2DeviceInfo[]>([])
  const [ipAddress, setIpAddress] = useState('Loading...')
  const [scanning, setScanning] = useState(false)

  const transitionTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    Network.getIpAddressAsync()
      .then(setIpAddress)
      .catch(() => setIpAddress('Error'))
    if (!hasPermission) requestPermission()

    // Warm-up delay để CameraX ổn định trước khi cho phép mount
    const readyTimer = setTimeout(() => setIsReady(true), 1000)
    // Khởi động Log Tracking
    logTracker.start()
    setMachineSN(getMachineSN())

    // Tự động update logs lên UI mỗi giây
    const timer = setInterval(() => {
      setDisplayLogs(logTracker.getLogs())
      setBandwidths(getUsbBandwidthInfo())
    }, 1500)

    return () => {
      clearInterval(timer)
      clearTimeout(readyTimer)
    }
  }, [])

  // Tắt hết khi rời screen
  useEffect(() => {
    if (!isFocused) {
      setActiveSlots(new Set())
      setErrorMsg(null)
    }
  }, [isFocused])

  // Tự động mở cam khi phát hiện thiết bị và Engine đã sẵn sàng
  useEffect(() => {
    if (isReady && devices.length > 0 && !hasAutoOpened.current) {
      const initialSlots = new Set<number>()

      // Auto-open Slot 1 nếu có thiết bị ở index hiện tại
      if (devices[slot1Index]) {
        initialSlots.add(1)
      }

      // Auto-open Slot 2 nếu có thiết bị ở index hiện tại và khác ID với Slot 1
      if (devices[slot2Index] && devices[slot2Index].id !== devices[slot1Index]?.id) {
        initialSlots.add(2)
      }

      if (initialSlots.size > 0) {
        hasAutoOpened.current = true
        setMountKeys((prev) => ({ ...prev, 1: prev[1] + 1, 2: prev[2] + 1 }))
        setActiveSlots(initialSlots)
      }
    }
  }, [isReady, devices.length, slot1Index, slot2Index])

  useEffect(() => {
    return () => {
      if (transitionTimer.current) clearTimeout(transitionTimer.current)
    }
  }, [])

  // ── Error handler ──
  const handleCameraError = useCallback(
    (slot: number, err: Error) => {
      const currentDevice = slot === 1 ? devices[slot1Index] : devices[slot2Index]
      if (currentDevice) {
        setFailedDeviceIds((prev) => new Set([...prev, currentDevice.id]))
      }

      setActiveSlots((prev) => {
        const next = new Set(prev)
        next.delete(slot)
        return next
      })

      setIsTransitioning(true)
      setErrorMsg(`❌ Camera ${slot} lỗi: thiết bị không tương thích hoặc tài nguyên bận`)

      transitionTimer.current = setTimeout(() => {
        setIsTransitioning(false)
      }, 1500)
    },
    [devices, slot1Index, slot2Index],
  )

  // ── Toggle cam – exclusive access ──
  const toggleSlot = useCallback(
    (slot: number) => {
      if (isTransitioning || !isReady) return

      const targetDeviceIdx = slot === 1 ? slot1Index : slot2Index
      const targetDevice = devices[targetDeviceIdx]

      if (!targetDevice) {
        setErrorMsg(`⚠️ Không tìm thấy thông tin camera cho slot ${slot}`)
        return
      }

      if (activeSlots.has(slot)) {
        setActiveSlots((prev) => {
          const next = new Set(prev)
          next.delete(slot)
          return next
        })
        setErrorMsg(null)
        return
      }

      // Kiểm tra device đã biết lỗi chưa
      if (failedDeviceIds.has(targetDevice.id)) {
        setErrorMsg(`⚠️ Camera ID ${targetDevice.id} đã báo lỗi trước đó.`)
        return
      }

      // [QUAN TRỌNG] Kiểm tra xem camera ID này có đang được dùng ở slot kia không
      const otherSlot = slot === 1 ? 2 : 1
      const otherDeviceIdx = otherSlot === 1 ? slot1Index : slot2Index
      const otherDevice = devices[otherDeviceIdx]
      if (activeSlots.has(otherSlot) && otherDevice?.id === targetDevice.id) {
        setErrorMsg(`❌ Camera ID ${targetDevice.id} đang được sử dụng ở Slot ${otherSlot}.`)
        return
      }

      if (!isConcurrentMode) {
        // Exclusive Mode: Tắt mọi thứ trước
        setActiveSlots(new Set())
        setIsTransitioning(true)
        setErrorMsg(null)

        // Chờ hardware release trước khi mở cam mới (700ms cho HAL)
        transitionTimer.current = setTimeout(() => {
          setMountKeys((prev) => ({ ...prev, [slot]: prev[slot] + 1 }))
          setActiveSlots(new Set([slot]))
          setIsTransitioning(false)
        }, 700)
      } else {
        // Concurrent Mode: Mở trực tiếp
        setMountKeys((prev) => ({ ...prev, [slot]: prev[slot] + 1 }))
        setActiveSlots((prev) => new Set([...prev, slot]))
      }
    },
    [
      activeSlots,
      isTransitioning,
      isReady,
      slot1Index,
      slot2Index,
      devices,
      failedDeviceIds,
      isConcurrentMode,
    ],
  )

  const handleExportLog = async () => {
    try {
      const res = exportLogToFile(logTracker.getLogs())
      setErrorMsg(`💾 ${res}`)
    } catch (e: any) {
      setErrorMsg(`❌ Lỗi export: ${e.message}`)
    }
  }

  // ── USB + Camera2 scan ──
  const scanAll = async () => {
    setScanning(true)
    try {
      const usb = getConnectedUsbDevices()
      setUsbList(usb)
    } catch {
      setUsbList([])
    }
    try {
      const cam2 = getCamera2Devices()
      setCam2List(cam2)
      // correlate VisionCamera devices
      const vd = devices.map((d) => {
        const dev = d as any
        return { id: dev.id, name: dev.name, position: dev.position }
      })
      console.log('[SCAN] VisionCamera devices:', JSON.stringify(vd, null, 2))
      console.log('[SCAN] Camera2 devices:', JSON.stringify(cam2, null, 2))
    } catch {
      setCam2List([])
    }
    setScanning(false)
  }

  const isSlotActive = (slot: number) => {
    if (!isFocused || !isReady) return false
    return activeSlots.has(slot) && !isTransitioning
  }

  const d1 = devices[slot1Index]
  const d2 = devices[slot2Index]

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <AppHeader
          title="Camera Diagnostic"
          variant="white"
          showLeftButton
          onLeftPress={() => router.back()}
        />

        {/* Error / transition banner */}
        {(!isReady || errorMsg || isTransitioning) && (
          <View style={[styles.banner, { backgroundColor: errorMsg ? '#3a0000' : '#1a1a00' }]}>
            <Text style={[styles.bannerText, { color: errorMsg ? '#ff6666' : '#ffff00' }]}>
              {!isReady
                ? '⚙️ Đang khởi tạo Camera Engine...'
                : errorMsg
                  ? errorMsg
                  : '⏳ Đang giải phóng tài nguyên...'}
            </Text>
          </View>
        )}

        {/* Camera previews */}
        <View style={{ height: 320, padding: 4 }}>
          <View style={{ flex: 1, flexDirection: 'row' }}>
            {/* Slot 1 */}
            <View style={{ flex: 1, margin: 4 }}>
              <CameraSlot
                device={d1}
                label={`CAM 1 — ID: ${d1?.id ?? '?'}`}
                isActive={isSlotActive(1)}
                mountKey={mountKeys[1]}
                onCameraError={(err) => handleCameraError(1, err)}
              />
              <View style={{ flexDirection: 'row', marginTop: 6, gap: 4 }}>
                <TouchableOpacity
                  onPress={() => setSlot1Index((p) => (p + 1) % Math.max(devices.length, 1))}
                  style={styles.cycleBtn}
                >
                  <Text style={styles.cycleBtnText}>⟳ Đổi</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => toggleSlot(1)}
                  disabled={isTransitioning}
                  style={[
                    styles.toggleBtn,
                    {
                      backgroundColor:
                        isTransitioning || !isReady
                          ? '#333'
                          : activeSlots.has(1)
                            ? '#ff4444'
                            : '#00cc44',
                      flex: 1,
                    },
                  ]}
                >
                  <Text style={styles.toggleBtnText}>
                    {isTransitioning || !isReady ? '...' : activeSlots.has(1) ? 'TẮT' : 'BẬT'}
                  </Text>
                </TouchableOpacity>
              </View>
              {d1 && failedDeviceIds.has(d1.id) && <Text style={styles.failedLabel}>⚠ Lỗi hw</Text>}
            </View>

            {/* Slot 2 */}
            <View style={{ flex: 1, margin: 4 }}>
              <CameraSlot
                device={d2}
                label={`CAM 2 — ID: ${d2?.id ?? '?'}`}
                isActive={isSlotActive(2)}
                mountKey={mountKeys[2]}
                onCameraError={(err) => handleCameraError(2, err)}
              />
              <View style={{ flexDirection: 'row', marginTop: 6, gap: 4 }}>
                <TouchableOpacity
                  onPress={() => setSlot2Index((p) => (p + 1) % Math.max(devices.length, 1))}
                  style={styles.cycleBtn}
                >
                  <Text style={styles.cycleBtnText}>⟳ Đổi</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => toggleSlot(2)}
                  disabled={isTransitioning}
                  style={[
                    styles.toggleBtn,
                    {
                      backgroundColor:
                        isTransitioning || !isReady
                          ? '#333'
                          : activeSlots.has(2)
                            ? '#ff4444'
                            : '#00cc44',
                      flex: 1,
                    },
                  ]}
                >
                  <Text style={styles.toggleBtnText}>
                    {isTransitioning || !isReady ? '...' : activeSlots.has(2) ? 'TẮT' : 'BẬT'}
                  </Text>
                </TouchableOpacity>
              </View>
              {d2 && failedDeviceIds.has(d2.id) && <Text style={styles.failedLabel}>⚠ Lỗi hw</Text>}
            </View>
          </View>
        </View>

        {/* Diagnostic panel */}
        <View style={{ flex: 1, backgroundColor: '#050505', padding: 12 }}>
          <View style={styles.scanRow}>
            <Text style={styles.sectionTitle}>CAMERA2 DIAGNOSTIC</Text>
            <TouchableOpacity onPress={scanAll} disabled={scanning} style={styles.scanBtn}>
              <Text style={styles.scanBtnText}>{scanning ? 'Đang quét...' : '⟳ QUÉT'}</Text>
            </TouchableOpacity>
          </View>

          <ScrollView style={{ flex: 1 }}>
            {/* VisionCamera list */}
            <Text style={styles.subTitle}>VisionCamera ({devices.length} thiết bị)</Text>
            {devices.length === 0 && (
              <Text style={styles.dimText}>Không thấy camera nào. Kiểm tra permission.</Text>
            )}
            {devices.map((dev, idx) => {
              const d = dev as any
              const isFailed = failedDeviceIds.has(d.id)
              return (
                <View
                  key={d.id}
                  style={[styles.deviceRow, { borderLeftColor: isFailed ? '#ff4444' : '#333' }]}
                >
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.deviceName, { color: isFailed ? '#ff6666' : 'white' }]}>
                        {isFailed ? '⚠ ' : ''}
                        {d.name} (ID: {d.id})
                      </Text>
                      <Text style={styles.deviceSub}>{d.position}</Text>
                    </View>
                    <View style={{ flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        onPress={() => setSlot1Index(idx)}
                        style={[
                          styles.assignBtn,
                          { backgroundColor: slot1Index === idx ? '#00cc44' : '#222' },
                        ]}
                      >
                        <Text
                          style={{ fontSize: 10, color: slot1Index === idx ? 'black' : 'white' }}
                        >
                          C1
                        </Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        onPress={() => setSlot2Index(idx)}
                        style={[
                          styles.assignBtn,
                          { backgroundColor: slot2Index === idx ? '#00cc44' : '#222' },
                        ]}
                      >
                        <Text
                          style={{ fontSize: 10, color: slot2Index === idx ? 'black' : 'white' }}
                        >
                          C2
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              )
            })}

            {/* Camera2 API list */}
            {cam2List.length > 0 && (
              <>
                <View style={styles.divider} />
                <Text style={styles.subTitle}>Camera2 HAL ({cam2List.length} thiết bị)</Text>
                {cam2List.map((c) => (
                  <View
                    key={c.id}
                    style={[
                      styles.deviceRow,
                      {
                        borderLeftColor: c.facing.includes('EXTERNAL')
                          ? '#00aaff'
                          : c.error
                            ? '#ff4444'
                            : '#555',
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: c.error ? '#ff6666' : 'white',
                        fontWeight: 'bold',
                        fontSize: 11,
                      }}
                    >
                      ID: {c.id} — {c.facing}
                    </Text>
                    {c.hwLevel && <Text style={styles.deviceSub}>HW Level: {c.hwLevel}</Text>}
                    {c.error && (
                      <Text style={{ color: '#ff4444', fontSize: 10 }}>❌ {c.error}</Text>
                    )}
                  </View>
                ))}
              </>
            )}

            {/* USB system list */}
            {usbList.length > 0 && (
              <>
                <View style={styles.divider} />
                <View style={styles.scanRow}>
                  <Text style={styles.subTitle}>USB Host Devices ({usbList.length})</Text>
                  {bandwidths.length > 0 && (
                    <Text style={{ color: '#00cc44', fontSize: 10 }}>● Bandwidth monitored</Text>
                  )}
                </View>
                {usbList.map((usb, i) => {
                  const bw = bandwidths.find((b) => b.vid === usb.vid && b.pid === usb.pid)
                  return (
                    <View
                      key={usb.deviceName + i}
                      style={[styles.deviceRow, { borderLeftColor: '#ff8800' }]}
                    >
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                        <Text style={{ color: '#aaa', fontWeight: 'bold', fontSize: 11 }}>
                          {usb.productName}
                        </Text>
                        {bw && (
                          <Text style={{ color: '#ffcc00', fontSize: 10 }}>Speed: {bw.speed}</Text>
                        )}
                      </View>
                      <Text style={styles.deviceSub}>
                        VID: {usb.vid} | PID: {usb.pid} | Class: {usb.deviceClass}
                        {usb.deviceClass === 239 || usb.deviceClass === 14 ? ' (UVC Camera)' : ''}
                      </Text>
                    </View>
                  )
                })}
              </>
            )}

            <View style={styles.divider} />
            <View style={styles.scanRow}>
              <Text style={styles.sectionTitle}>TERMINAL LOG (DEBUG)</Text>
              <TouchableOpacity
                onPress={() => logTracker.clear()}
                style={[styles.scanBtn, { backgroundColor: '#333' }]}
              >
                <Text style={[styles.scanBtnText, { color: 'white' }]}>CLEAR</Text>
              </TouchableOpacity>
            </View>
            <View style={styles.terminal}>
              <ScrollView nestedScrollEnabled style={{ height: 200 }}>
                <Text style={styles.terminalText}>{displayLogs || 'No logs tracked yet...'}</Text>
              </ScrollView>
            </View>

            <View style={{ height: 40 }} />
          </ScrollView>
        </View>

        {/* Floating Actions */}
        <View style={styles.floatingActions}>
          <TouchableOpacity
            onPress={() => setIsConcurrentMode(!isConcurrentMode)}
            style={[styles.actionBtn, { backgroundColor: isConcurrentMode ? '#ff4444' : '#444' }]}
          >
            <Text style={styles.actionBtnText}>
              {isConcurrentMode ? 'SINGLE MODE' : 'CONCURRENT MODE'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={handleExportLog}
            style={[styles.actionBtn, { backgroundColor: '#00cc44' }]}
          >
            <Text style={styles.actionBtnText}>CAPTURE LOGS (To File)</Text>
          </TouchableOpacity>
        </View>

        {/* Footer */}
        <View style={styles.footer}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: 'white', fontSize: 12, fontWeight: 'bold' }}>
              SN: {machineSN}
            </Text>
            <Text style={{ color: 'white', fontSize: 12, fontWeight: 'bold' }}>
              IP: {ipAddress}
            </Text>
          </View>
          <Text style={{ color: '#555', fontSize: 10, marginTop: 4 }}>
            {Platform.OS} | Cam: {devices.length} | Mode:{' '}
            {isConcurrentMode ? 'Concurrent' : 'Exclusive'} | Active: {activeSlots.size}
          </Text>
        </View>
      </SafeAreaView>
    </View>
  )
}

const styles = StyleSheet.create({
  slotContainer: {
    flex: 1,
    backgroundColor: '#0d0d0d',
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 2,
    minHeight: 160,
  },
  slotEmpty: {
    flex: 1,
    backgroundColor: '#111',
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 160,
  },
  slotEmptyText: { color: '#333', fontSize: 11 },
  slotLabel: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(0,0,0,0.75)',
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 4,
  },
  slotLabelText: { color: 'white', fontSize: 9, fontWeight: 'bold' },
  slotInactiveText: { color: '#444', fontSize: 9 },
  cycleBtn: {
    backgroundColor: '#1a1a1a',
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 6,
    justifyContent: 'center',
  },
  cycleBtnText: { color: '#888', fontSize: 12 },
  toggleBtn: {
    paddingVertical: 8,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toggleBtnText: { fontWeight: 'bold', fontSize: 12, color: 'black' },
  failedLabel: { color: '#ff4444', fontSize: 9, textAlign: 'center', marginTop: 2 },
  banner: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#333',
  },
  bannerText: { fontSize: 11, textAlign: 'center' },
  scanRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: { color: '#00cc44', fontWeight: 'bold', fontSize: 12 },
  scanBtn: {
    backgroundColor: '#00cc44',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 6,
  },
  scanBtnText: { color: 'black', fontWeight: 'bold', fontSize: 12 },
  subTitle: {
    color: '#888',
    fontSize: 10,
    fontWeight: 'bold',
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  dimText: { color: '#444', fontSize: 10, marginBottom: 8 },
  deviceRow: {
    backgroundColor: '#111',
    padding: 10,
    borderRadius: 8,
    marginBottom: 6,
    borderLeftWidth: 3,
  },
  deviceName: { fontWeight: 'bold', fontSize: 11 },
  deviceSub: { color: '#555', fontSize: 9, marginTop: 2 },
  assignBtn: { padding: 6, borderRadius: 4, minWidth: 28, alignItems: 'center' },
  divider: { height: 1, backgroundColor: '#1a1a1a', marginVertical: 12 },
  terminal: {
    backgroundColor: '#000',
    padding: 8,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#333',
  },
  terminalText: { color: '#00cc44', fontFamily: 'monospace', fontSize: 9 },
  floatingActions: { flexDirection: 'row', padding: 8, gap: 8, backgroundColor: '#000' },
  actionBtn: { flex: 1, paddingVertical: 12, borderRadius: 8, alignItems: 'center' },
  actionBtnText: { color: 'white', fontWeight: 'bold', fontSize: 11 },
  footer: { backgroundColor: '#0a0a0a', padding: 12, borderTopWidth: 1, borderTopColor: '#1a1a1a' },
})
