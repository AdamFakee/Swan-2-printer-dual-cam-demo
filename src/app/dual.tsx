import { AppHeader } from '@/shared/components/ui'
import { useIsFocused } from '@react-navigation/native'
import * as Network from 'expo-network'
import { useRouter } from 'expo-router'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  useCameraPermission,
} from 'react-native-vision-camera'

import {
  IminUsbCameraView,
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

// =============================================================================
// ─── THÔNG SỐ CẤU HÌNH (CONSTANTS) ───────────────────────────────────────────
// =============================================================================

// (Đã xóa CAMERA_CONSTRAINTS vì cấu hình MJPEG chuyển sang Native Code)

// =============================================================================
// ─── COMPONENT CON: CAMERA_SLOT ──────────────────────────────────────────────
// =============================================================================

/**
 * Hiển thị luồng video thực tế từ VisionCamera.
 * Component này chỉ được mount khi isActive=true để tránh chiếm giữ tài nguyên Camera2 vô ích.
 */
function CameraSlot({ cameraIndex, label, isActive, mountKey, onCameraError }: any) {
  return (
    <View
      style={[
        styles.slotContainer,
        { borderColor: isActive ? '#00ff00' : 'rgba(255,255,255,0.1)' },
      ]}
    >
      {/*
        CHIẾN LƯỢC "mount một lần, giữ mãi mãi":
        Với IminUsbCameraView, chúng ta sử dụng Native USB Host API
        giúp 2 camera chạy độc lập hoàn toàn mà không sợ tranh chấp Camera2 HAL.
      */}
      {mountKey > 0 && (
        <IminUsbCameraView
          key={`uvc-cam-${cameraIndex}-${mountKey}`}
          style={StyleSheet.absoluteFill}
          cameraIndex={cameraIndex}
          isActive={isActive}
          onCameraOpen={(e: any) => console.log(`[UVC] Camera ${cameraIndex} opened:`, e.nativeEvent)}
          onCameraError={(e: any) => onCameraError(new Error(e.nativeEvent?.reason || 'Unknown error'))}
        />
      )}
      <View style={styles.slotLabel}>
        <Text style={styles.slotLabelText}>{label}</Text>
        {!isActive && <Text style={styles.slotInactiveText}>Đã tắt</Text>}
      </View>
    </View>
  )
}

// =============================================================================
// ─── COMPONENT CON: SLOT_CONTROLS ────────────────────────────────────────────
// =============================================================================

/**
 * Giao diện điều khiển (Bật/Tắt/Đổi) cho từng Slot camera.
 */
function SlotControls({ slot, device, active, failed, onToggle, onCycle, disabled }: any) {
  return (
    <View style={{ flex: 1, margin: 4 }}>
      <View style={{ flexDirection: 'row', gap: 4, marginTop: 6 }}>
        <TouchableOpacity onPress={onCycle} style={styles.cycleBtn}>
          <Text style={styles.cycleBtnText}>⟳ Đổi</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={() => onToggle(slot)}
          disabled={disabled}
          style={[
            styles.toggleBtn,
            {
              backgroundColor: disabled ? '#333' : active ? '#ff4444' : '#00cc44',
              flex: 1,
            },
          ]}
        >
          <Text style={styles.toggleBtnText}>{disabled ? '...' : active ? 'TẮT' : 'BẬT'}</Text>
        </TouchableOpacity>
      </View>
      {failed && <Text style={styles.failedLabel}>⚠ Thiết bị này báo lỗi trước đó</Text>}
    </View>
  )
}

// =============================================================================
// ─── COMPONENT CHÍNH: DUAL_CAMERA_SCREEN ──────────────────────────────────────
// =============================================================================

export default function DualCameraManualScreen() {
  const router = useRouter()
  const isFocused = useIsFocused()
  const { hasPermission, requestPermission } = useCameraPermission()
  // 1. Quản lý Camera (Slot, Mount, Concurrent)
  const [camCtrl, setCamCtrl] = useState({
    s1Idx: 0,
    s2Idx: 1,
    activeSlots: new Set<number>(),
    mountKeys: { 1: 0, 2: 0 } as Record<number, number>,
    failedIds: new Set<string>(),
    isConcurrent: true,
  })

  // 2. Thông tin hệ thống và chẩn đoán
  const [sysInfo, setSysInfo] = useState({
    sn: 'Checking...',
    ip: 'Loading...',
    usb: [] as UsbDeviceInfo[],
    cam2: [] as Camera2DeviceInfo[],
    bw: [] as BandwidthInfo[],
    logs: '',
    scanning: false,
    ready: false,
    transitioning: false,
    error: null as string | null,
  })

  // Dùng danh sách USB Host Devices thay vì VisionCamera devices
  const devices = sysInfo.usb.filter((u) => u.deviceClass === 239 || u.deviceClass === 14)

  const hasAutoOpened = useRef(false)
  const transitionTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // ── Khởi tạo hệ thống (Timers, Logs, IP) ─────────────────────────────────────
  useEffect(() => {
    Network.getIpAddressAsync()
      .then((ip) => setSysInfo((s) => ({ ...s, ip })))
      .catch(() => {})
    if (!hasPermission) requestPermission()

    // Delay 1 giây để đảm bảo Native Module CameraX đã sẵn sàng hoàn toàn
    const readyT = setTimeout(() => setSysInfo((s) => ({ ...s, ready: true })), 1000)
    logTracker.start()

    const initialScan = () => {
      try {
        const usb = getConnectedUsbDevices()
        const cam2 = getCamera2Devices()
        setSysInfo((s) => ({ ...s, usb, cam2 }))
      } catch (e) {}
    }
    initialScan()

    // Cập nhật thông tin chẩn đoán định kỳ (1.5s)
    const intervalT = setInterval(() => {
      setSysInfo((s) => ({
        ...s,
        sn: getMachineSN(),
        logs: logTracker.getLogs(),
        bw: getUsbBandwidthInfo(),
        usb: getConnectedUsbDevices() // refresh danh sách uvc
      }))
    }, 1500)

    return () => {
      clearInterval(intervalT)
      clearTimeout(readyT)
      if (transitionTimer.current) clearTimeout(transitionTimer.current)
    }
  }, [])

  // Tự động giải phóng camera khi người dùng rời khỏi màn hình
  useEffect(() => {
    if (!isFocused) {
      setCamCtrl((c) => ({ ...c, activeSlots: new Set() }))
      setSysInfo((s) => ({ ...s, error: null }))
    }
  }, [isFocused])

  // Logic tự động mở cam ngay khi phát hiện thiết bị (lần đầu tiên)
  // PHÂN TẦNG: Cam A bật trước, Cam B bật sau 2 giây để USB controller
  // có thời gian đàm phán băng thông mà không làm gián đoạn Cam A.
  useEffect(() => {
    if (sysInfo.ready && devices.length > 0 && !hasAutoOpened.current) {
      const { s1Idx, s2Idx } = camCtrl
      hasAutoOpened.current = true

      // Bước 1: Bật Cam A ngay lập tức
      if (devices[s1Idx]) {
        setCamCtrl((c) => ({
          ...c,
          mountKeys: { ...c.mountKeys, 1: 1 },
          activeSlots: new Set([1]),
        }))
      }

      // Bước 2: Bật Cam B sau 2 giây (để USB settle), chỉ mở nếu khác thiết bị với Slot 1
      if (devices[s2Idx] && (devices[s2Idx].vid !== devices[s1Idx]?.vid || devices[s2Idx].pid !== devices[s1Idx]?.pid)) {
        setTimeout(() => {
          setCamCtrl((c) => ({
            ...c,
            mountKeys: { ...c.mountKeys, 2: 1 },
            activeSlots: new Set([...c.activeSlots, 2]),
          }))
        }, 2000)
      }
    }
  }, [sysInfo.ready, devices.length, camCtrl.s1Idx, camCtrl.s2Idx])

  // ── Handlers (Sự kiện) ───────────────────────────────────────────────────────

  const handleCameraError = useCallback(
    (slot: number, err: Error) => {
      const dev = slot === 1 ? devices[camCtrl.s1Idx] : devices[camCtrl.s2Idx]
      // Đánh dấu thiết bị lỗi để người dùng không cố mở lại gây crash HAL
      if (dev) setCamCtrl((c) => ({ ...c, failedIds: new Set([...c.failedIds, `${dev.vid}:${dev.pid}`]) }))

      setCamCtrl((c) => {
        const next = new Set(c.activeSlots)
        next.delete(slot)
        return { ...c, activeSlots: next }
      })

      setSysInfo((s) => ({
        ...s,
        transitioning: true,
        error: `❌ Cam ${slot} bị lỗi BUS hoặc đang bị chiếm bởi App khác`,
      }))
      transitionTimer.current = setTimeout(
        () => setSysInfo((s) => ({ ...s, transitioning: false })),
        1500,
      )
    },
    [devices, camCtrl.s1Idx, camCtrl.s2Idx],
  )

  const toggleSlot = useCallback(
    (slot: number) => {
      if (sysInfo.transitioning || !sysInfo.ready) return
      const idx = slot === 1 ? camCtrl.s1Idx : camCtrl.s2Idx
      const dev = devices[idx]

      if (!dev)
        return setSysInfo((s) => ({ ...s, error: `⚠️ Không tìm thấy thiết bị cho slot ${slot}` }))

      // Nếu đang bật -> Tắt
      if (camCtrl.activeSlots.has(slot)) {
        return setCamCtrl((c) => {
          const next = new Set(c.activeSlots)
          next.delete(slot)
          return { ...c, activeSlots: next }
        })
      }

      // Kiểm tra chặn mở lại thiết bị đã biết là lỗi
      if (camCtrl.failedIds.has(`${dev.vid}:${dev.pid}`)) {
        return setSysInfo((s) => ({
          ...s,
          error: `⚠️ Camera UVC này không ổn định, hãy kiểm tra cáp USB.`,
        }))
      }

      // Chặn mở trùng thiết bị trên cả 2 slot
      const otherSlot = slot === 1 ? 2 : 1
      const otherDev = devices[otherSlot === 1 ? camCtrl.s1Idx : camCtrl.s2Idx]
      if (camCtrl.activeSlots.has(otherSlot) && otherDev && otherDev.vid === dev.vid && otherDev.pid === dev.pid) {
        return setSysInfo((s) => ({
          ...s,
          error: `❌ Camera này đã được sử dụng ở Slot ${otherSlot}`,
        }))
      }

      if (!camCtrl.isConcurrent) {
        // CHẾ ĐỘ ĐƠN: Tắt cam cũ và increment mountKey để force remount hoàn toàn
        setCamCtrl((c) => ({ ...c, activeSlots: new Set() }))
        setSysInfo((s) => ({ ...s, transitioning: true, error: null }))
        transitionTimer.current = setTimeout(() => {
          setCamCtrl((c) => ({
            ...c,
            mountKeys: { ...c.mountKeys, [slot]: c.mountKeys[slot] + 1 },
            activeSlots: new Set([slot]),
          }))
          setSysInfo((s) => ({ ...s, transitioning: false }))
        }, 700)
      } else {
        // CHẾ ĐỘ SONG SONG - PHÂN TẦNG (STAGED ACTIVATION):
        // Bước 1: Mount camera với isActive=false (tạo Camera2 session thụ động)
        //         → USB controller biết camera tồn tại nhưng CHƯA stream.
        // Bước 2: Sau 1.5 giây, thêm vào activeSlots để bắt đầu stream.
        //         → Hardware đã settle, ít khả năng làm gián đoạn camera kia.
        const isFirstMount = camCtrl.mountKeys[slot] === 0
        setCamCtrl((c) => ({
          ...c,
          mountKeys: isFirstMount ? { ...c.mountKeys, [slot]: 1 } : c.mountKeys,
          // KHÔNG thêm vào activeSlots ngay — chờ delay bên dưới
        }))
        transitionTimer.current = setTimeout(
          () => {
            setCamCtrl((c) => ({
              ...c,
              activeSlots: new Set([...c.activeSlots, slot]),
            }))
          },
          isFirstMount ? 1500 : 0,
        ) // Lần đầu: delay 1.5s. Các lần sau: ngay lập tức.
      }
    },
    [camCtrl, sysInfo.ready, sysInfo.transitioning, devices],
  )

  const scanAll = async () => {
    setSysInfo((s) => ({ ...s, scanning: true }))
    try {
      const usb = getConnectedUsbDevices()
      const cam2 = getCamera2Devices()
      setSysInfo((s) => ({ ...s, usb, cam2, scanning: false }))
    } catch {
      setSysInfo((s) => ({ ...s, scanning: false }))
    }
  }

  // Một slot camera được coi là ACTIVE nếu:
  //   1. Screen đang được focus (không bị che khuất)
  //   2. CameraX Engine đã sẵn sàng (sau warm-up 1 giây)
  //   3. Slot đó có trong danh sách activeSlots
  // LƯU Ý: KHÔNG dùng !transitioning ở đây vì transitioning chỉ disable
  //   các nút bấm, không được làm đơ camera đang hoạt động bình thường.
  const isSlotActive = (slot: number) => isFocused && sysInfo.ready && camCtrl.activeSlots.has(slot)

  const d1 = devices[camCtrl.s1Idx]
  const d2 = devices[camCtrl.s2Idx]

  // ── Render Helpers ───────────────────────────────────────────────────────────

  const renderDiagnosticList = () => (
    <ScrollView style={{ flex: 1 }}>
      <Text style={styles.subTitle}>USB Video Devices (UVC)</Text>
      {devices.length === 0 && <Text style={styles.dimText}>Không tìm thấy USB Camera nào.</Text>}
      {devices.map((dev, idx) => {
        const isFailed = camCtrl.failedIds.has(`${dev.vid}:${dev.pid}`)
        const isS1 = camCtrl.s1Idx === idx
        const isS2 = camCtrl.s2Idx === idx
        return (
          <View
            key={`uvc-${dev.vid}-${dev.pid}-${idx}`}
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
                  {dev.productName}
                </Text>
                <Text style={styles.deviceSub}>
                  VID: {dev.vid} | PID: {dev.pid}
                </Text>
              </View>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <TouchableOpacity
                  onPress={() => setCamCtrl((c) => ({ ...c, s1Idx: idx }))}
                  style={[styles.assignBtn, { backgroundColor: isS1 ? '#00cc44' : '#222' }]}
                >
                  <Text style={{ color: isS1 ? 'black' : 'white', fontSize: 10 }}>C1</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => setCamCtrl((c) => ({ ...c, s2Idx: idx }))}
                  style={[styles.assignBtn, { backgroundColor: isS2 ? '#00cc44' : '#222' }]}
                >
                  <Text style={{ color: isS2 ? 'black' : 'white', fontSize: 10 }}>C2</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        )
      })}

      {sysInfo.cam2.length > 0 && (
        <>
          <View style={styles.divider} />
          <Text style={styles.subTitle}>Camera2 (Native HAL)</Text>
          {sysInfo.cam2.map((c) => (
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
                style={{ color: c.error ? '#ff6666' : 'white', fontWeight: 'bold', fontSize: 11 }}
              >
                ID: {c.id} — {c.facing}
              </Text>
              {c.error && <Text style={{ color: '#ff4444', fontSize: 10 }}>❌ {c.error}</Text>}
            </View>
          ))}
        </>
      )}

      <View style={styles.divider} />
      <Text style={styles.sectionTitle}>TERMINAL LOGS</Text>
      <View style={styles.terminal}>
        <ScrollView nestedScrollEnabled style={{ height: 200 }}>
          <Text style={styles.terminalText}>{sysInfo.logs || 'No logs tracked yet...'}</Text>
        </ScrollView>
      </View>
    </ScrollView>
  )

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <AppHeader
          title="Camera Diagnostic"
          variant="white"
          showLeftButton
          onLeftPress={() => router.back()}
        />

        {/* Banner thông báo trạng thái */}
        {(!sysInfo.ready || sysInfo.error || sysInfo.transitioning) && (
          <View style={[styles.banner, { backgroundColor: sysInfo.error ? '#3a0000' : '#1a1a00' }]}>
            <Text style={[styles.bannerText, { color: sysInfo.error ? '#ff6666' : '#ffff00' }]}>
              {!sysInfo.ready
                ? '⚙️ Đang khởi tạo Camera Engine...'
                : sysInfo.error
                  ? sysInfo.error
                  : '⏳ Đang giải phóng tài nguyên...'}
            </Text>
          </View>
        )}

        {/* Khu vực Dual Camera Preview */}
        <View style={{ height: 320, padding: 4 }}>
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <View style={{ flex: 1, margin: 4 }}>
              <CameraSlot
                cameraIndex={camCtrl.s1Idx}
                label={`SLOT 1 — UVC Cam ${camCtrl.s1Idx}`}
                isActive={isSlotActive(1)}
                mountKey={camCtrl.mountKeys[1]}
                onCameraError={(e: any) => handleCameraError(1, e)}
              />
              <SlotControls
                slot={1}
                device={d1}
                active={isSlotActive(1)}
                failed={d1 && camCtrl.failedIds.has(`${d1.vid}:${d1.pid}`)}
                onToggle={toggleSlot}
                onCycle={() =>
                  setCamCtrl((c) => ({ ...c, s1Idx: (c.s1Idx + 1) % Math.max(devices.length, 1) }))
                }
                disabled={sysInfo.transitioning || !sysInfo.ready}
              />
            </View>
            <View style={{ flex: 1, margin: 4 }}>
              <CameraSlot
                cameraIndex={camCtrl.s2Idx}
                label={`SLOT 2 — UVC Cam ${camCtrl.s2Idx}`}
                isActive={isSlotActive(2)}
                mountKey={camCtrl.mountKeys[2]}
                onCameraError={(e: any) => handleCameraError(2, e)}
              />
              <SlotControls
                slot={2}
                device={d2}
                active={isSlotActive(2)}
                failed={d2 && camCtrl.failedIds.has(`${d2.vid}:${d2.pid}`)}
                onToggle={toggleSlot}
                onCycle={() =>
                  setCamCtrl((c) => ({ ...c, s2Idx: (c.s2Idx + 1) % Math.max(devices.length, 1) }))
                }
                disabled={sysInfo.transitioning || !sysInfo.ready}
              />
            </View>
          </View>
        </View>

        {/* Khu vực bảng điều khiển và chẩn đoán */}
        <View style={{ flex: 1, backgroundColor: '#050505', padding: 12 }}>
          <View style={styles.scanRow}>
            <Text style={styles.sectionTitle}>DIAGNOSTIC PANEL</Text>
            <TouchableOpacity onPress={scanAll} disabled={sysInfo.scanning} style={styles.scanBtn}>
              <Text style={styles.scanBtnText}>{sysInfo.scanning ? 'Quét...' : '⟳ QUÉT HAL'}</Text>
            </TouchableOpacity>
          </View>
          {renderDiagnosticList()}
        </View>

        {/* Nút hành động nổi */}
        <View style={styles.floatingActions}>
          <TouchableOpacity
            onPress={() => setCamCtrl((c) => ({ ...c, isConcurrent: !c.isConcurrent }))}
            style={[
              styles.actionBtn,
              { backgroundColor: camCtrl.isConcurrent ? '#ff4444' : '#444' },
            ]}
          >
            <Text style={styles.actionBtnText}>
              {camCtrl.isConcurrent ? 'SINGLE MODE' : 'CONCURRENT MODE'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={async () => {
              try {
                const res = exportLogToFile(logTracker.getLogs())
                setSysInfo((s) => ({ ...s, error: `💾 ${res}` }))
              } catch (e: any) {
                setSysInfo((s) => ({ ...s, error: `❌ ${e.message}` }))
              }
            }}
            style={[styles.actionBtn, { backgroundColor: '#00cc44' }]}
          >
            <Text style={styles.actionBtnText}>XUẤT LOG FILE</Text>
          </TouchableOpacity>
        </View>

        {/* Footer thông tin máy */}
        <View style={styles.footer}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={styles.footerText}>SN: {sysInfo.sn}</Text>
            <Text style={styles.footerText}>IP: {sysInfo.ip}</Text>
          </View>
          <Text style={styles.footerSubText}>
            {Platform.OS} | Cam: {devices.length} | Mode:{' '}
            {camCtrl.isConcurrent ? 'Concurrent' : 'Exclusive'} | Active: {camCtrl.activeSlots.size}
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
  failedLabel: {
    color: '#ff4444',
    fontSize: 9,
    textAlign: 'center',
    marginTop: 2,
    fontWeight: 'bold',
  },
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
  dimText: {
    color: '#444',
    fontSize: 11,
    fontStyle: 'italic',
    textAlign: 'center',
    marginVertical: 10,
  },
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
  actionBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtnText: { color: 'white', fontWeight: 'bold', fontSize: 11 },
  footer: { backgroundColor: '#0a0a0a', padding: 12, borderTopWidth: 1, borderTopColor: '#1a1a1a' },
  footerText: { color: 'white', fontSize: 11, fontWeight: 'bold' },
  footerSubText: { color: '#555', fontSize: 10, marginTop: 4 },
})
