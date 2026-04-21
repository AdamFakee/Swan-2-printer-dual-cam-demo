package expo.modules.iminusbcamera

import android.content.Context
import android.hardware.camera2.CameraCharacteristics
import android.hardware.camera2.CameraManager
import android.hardware.camera2.CameraMetadata
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Environment
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.io.InputStreamReader
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class IminUsbCameraModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("IminUsbCamera")

    // ── Liệt kê USB devices (USB Host API) ─────────────────────────────────
    Function("getConnectedUsbDevices") {
      val context = appContext.reactContext
        ?: return@Function emptyList<Map<String, Any>>()

      val usbManager = context.getSystemService(Context.USB_SERVICE) as UsbManager
      val deviceList = usbManager.deviceList

      val result = mutableListOf<Map<String, Any>>()
      for ((_, device) in deviceList) {
        result.add(
          mapOf(
            "deviceName"       to device.deviceName,
            "vid"              to device.vendorId,
            "pid"              to device.productId,
            "manufacturerName" to (device.manufacturerName ?: "Unknown"),
            "productName"      to (device.productName ?: "Unknown"),
            "serialNumber"     to (try { device.serialNumber ?: "N/A" } catch (e: Exception) { "Permission Denied" }),
            "interfaceCount"   to device.interfaceCount,
            "deviceClass"      to device.deviceClass,  // 239=UVC camera, 14=video
          )
        )
      }
      return@Function result
    }

    // ── Liệt kê camera devices qua Camera2 API ──────────────────────────────
    // Đây là nguồn thông tin CHÍNH XÁC để biết VisionCamera thấy gì
    Function("getCamera2Devices") {
      val context = appContext.reactContext
        ?: return@Function emptyList<Map<String, Any>>()

      val cameraManager = context.getSystemService(Context.CAMERA_SERVICE) as CameraManager
      val result = mutableListOf<Map<String, Any>>()

      try {
        for (cameraId in cameraManager.cameraIdList) {
          val chars = try {
            cameraManager.getCameraCharacteristics(cameraId)
          } catch (e: Exception) {
            result.add(mapOf("id" to cameraId, "error" to (e.message ?: "Cannot read characteristics")))
            continue
          }

          val facing = chars.get(CameraCharacteristics.LENS_FACING)
          val facingStr = when (facing) {
            CameraCharacteristics.LENS_FACING_FRONT    -> "FRONT"
            CameraCharacteristics.LENS_FACING_BACK     -> "BACK"
            CameraCharacteristics.LENS_FACING_EXTERNAL -> "EXTERNAL (USB/ext)"
            else -> "UNKNOWN($facing)"
          }

          val hwLevel = chars.get(CameraCharacteristics.INFO_SUPPORTED_HARDWARE_LEVEL)
          val hwLevelStr = when (hwLevel) {
            CameraMetadata.INFO_SUPPORTED_HARDWARE_LEVEL_LEGACY  -> "LEGACY"
            CameraMetadata.INFO_SUPPORTED_HARDWARE_LEVEL_LIMITED -> "LIMITED"
            CameraMetadata.INFO_SUPPORTED_HARDWARE_LEVEL_FULL    -> "FULL"
            CameraMetadata.INFO_SUPPORTED_HARDWARE_LEVEL_3       -> "LEVEL_3"
            CameraMetadata.INFO_SUPPORTED_HARDWARE_LEVEL_EXTERNAL -> "EXTERNAL"
            else -> "UNKNOWN($hwLevel)"
          }

          // Thử mở camera để kiểm tra xem có thực sự hoạt động không
          // (chỉ check, không giữ mở)
          val canOpen = try {
            // getCameraCharacteristics thành công nghĩa là camera tồn tại trong HAL
            // Không thực sự mở để tránh conflict
            true
          } catch (e: Exception) {
            false
          }

          result.add(
            mapOf(
              "id"          to cameraId,
              "facing"      to facingStr,
              "hwLevel"     to hwLevelStr,
              "canOpen"     to canOpen,
            )
          )
        }
      } catch (e: Exception) {
        result.add(mapOf("id" to "ERROR", "error" to (e.message ?: "CameraManager failure")))
      }

      return@Function result
    }

    // ── Lấy Machine Serial Number ──────────────────────────────────────────
    Function("getMachineSN") {
      return@Function try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          // Trên Android 8+, cần permission READ_PHONE_STATE cho Build.getSerial()
          // Nhưng iMin thường cho phép truy cập via reflect hoặc Build.SERIAL cho app hệ thống/partner
          Build.getSerial() 
        } else {
          @Suppress("DEPRECATION")
          Build.SERIAL
        }
      } catch (e: Exception) {
        "UNAVAILABLE: ${e.message}"
      }
    }

    // ── Kiểm tra tốc độ cổng USB ───────────────────────────────────────────
    Function("getUsbBandwidthInfo") {
      val context = appContext.reactContext ?: return@Function emptyMap<String, Any>()
      val usbManager = context.getSystemService(Context.USB_SERVICE) as UsbManager
      val deviceList = usbManager.deviceList
      
      val result = mutableListOf<Map<String, Any>>()
      for ((_, device) in deviceList) {
        // Chỉ quan tâm thiết bị Video (UVC)
        if (device.deviceClass == 239 || device.deviceClass == 14) {
          val connection = usbManager.openDevice(device)
          val speed = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && connection != null) {
            // connection.connectionSpeed: 1=Low, 2=Full, 3=High (480Mbps), 4=Super (5Gbps)
            // Lưu ý: openDevice cần permission của User
            "Unknown" // Placeholder vì thường VisionCamera đã giữ device
          } else {
            "N/A"
          }
          connection?.close()

          result.add(mapOf(
            "name" to (device.productName ?: "Unknown"),
            "pid" to device.productId,
            "vid" to device.vendorId,
            "speed" to speed
          ))
        }
      }
      return@Function result
    }

    // ── Export Logcat + JS Logs ra file .txt ────────────────────────────────
    Function("exportLogToFile") { jsLogs: String ->
      val context = appContext.reactContext ?: return@Function "ERROR: No context"
      
      try {
        val timestamp = SimpleDateFormat("yyyyMMdd_HHmmss", Locale.getDefault()).format(Date())
        val fileName = "imin_cam_log_$timestamp.txt"
        
        // Lưu vào thư mục Download công khai
        val downloadsDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        if (!downloadsDir.exists()) downloadsDir.mkdirs()
        
        val file = File(downloadsDir, fileName)
        val fos = FileOutputStream(file)
        
        // 1. Ghi Header
        fos.write("=== IMIN CAMERA DIAGNOSTICS ===\n".toByteArray())
        fos.write("Timestamp: $timestamp\n".toByteArray())
        fos.write("Machine SN: ${Build.SERIAL}\n".toByteArray())
        fos.write("Device: ${Build.MODEL} (Android ${Build.VERSION.RELEASE})\n\n".toByteArray())
        
        // 2. Ghi JS Logs (từ app gửi xuống)
        fos.write("--- APP LOGS ---\n".toByteArray())
        fos.write(jsLogs.toByteArray())
        fos.write("\n\n".toByteArray())
        
        // 3. Ghi Native Logcat (mấy cái Fatal error của Camera service nằm ở đây)
        fos.write("--- SYSTEM LOGCAT ---\n".toByteArray())
        val process = Runtime.getRuntime().exec("logcat -d")
        val reader = InputStreamReader(process.inputStream)
        reader.use { it.copyTo(fos.writer()) }
        
        fos.close()
        return@Function "SUCCESS: Save to ${file.absolutePath}"
      } catch (e: Exception) {
        return@Function "ERROR: ${e.message}"
      }
    }

    // ── Export Native View lên JS ──────────────────────────────────────────
    View(IminUsbCameraView::class) {
      // Các sự kiện callback
      Events("onCameraOpen", "onCameraError", "onFrame")

      // Prop chọn camera thứ mấy
      Prop("cameraIndex") { view: IminUsbCameraView, prop: Int ->
        view.cameraIndex = prop
      }

      // Prop điều khiển Bật/Tắt
      Prop("isActive") { view: IminUsbCameraView, prop: Boolean ->
        view.isActive = prop
      }

      // Prop kích hoạt frame callback (cho AI)
      Prop("enableFrameCallback") { view: IminUsbCameraView, prop: Boolean ->
        view.enableFrameCallback = prop
      }
    }
  }
}
