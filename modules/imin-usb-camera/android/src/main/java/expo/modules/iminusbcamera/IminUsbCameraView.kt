package expo.modules.iminusbcamera

import android.content.Context
import android.graphics.SurfaceTexture
import android.hardware.usb.UsbDevice
import android.util.Log
import android.view.TextureView
import android.view.ViewGroup
import com.herohan.uvcapp.CameraHelper
import com.herohan.uvcapp.ICameraHelper
import com.serenegiant.usb.UVCCamera
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView

private const val TAG = "IminUsbCameraView"

class IminUsbCameraView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {

    private val onCameraOpen by EventDispatcher()
    private val onCameraError by EventDispatcher()

    private val textureView = TextureView(context).apply {
        layoutParams = ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT,
            ViewGroup.LayoutParams.MATCH_PARENT
        )
    }

    private var cameraHelper: CameraHelper? = null

    var cameraIndex: Int = 0
        set(value) {
            if (field != value) {
                field = value
                if (isActive) restartCamera()
            }
        }

    var isActive: Boolean = false
        set(value) {
            if (field != value) {
                field = value
                if (value) startCamera() else stopCamera()
            }
        }

    var enableFrameCallback: Boolean = false

    init {
        addView(textureView)
        
        textureView.surfaceTextureListener = object : TextureView.SurfaceTextureListener {
            override fun onSurfaceTextureAvailable(surface: SurfaceTexture, w: Int, h: Int) {
                Log.d(TAG, "Surface Available: $w x $h")
                cameraHelper?.addSurface(surface, false)
                if (isActive) startCamera()
            }
            override fun onSurfaceTextureSizeChanged(surface: SurfaceTexture, w: Int, h: Int) {}
            override fun onSurfaceTextureDestroyed(surface: SurfaceTexture): Boolean {
                cameraHelper?.removeSurface(surface)
                stopCamera()
                return true
            }
            override fun onSurfaceTextureUpdated(surface: SurfaceTexture) {}
        }

        setupCameraHelper()
    }

    private fun setupCameraHelper() {
        cameraHelper = CameraHelper().apply {
            setStateCallback(object : ICameraHelper.StateCallback {
                override fun onAttach(device: UsbDevice) {}
                override fun onDeviceOpen(device: UsbDevice, isNew: Boolean) {}
                
                override fun onCameraOpen(device: UsbDevice) {
                    val helper = cameraHelper ?: return
                    Log.i(TAG, "Camera Opened: ${device.productName}. Negotiating MJPEG/640x480...")
                    
                    try {
                        val supportedSizes = helper.supportedSizeList
                        // Ưa tiên MJPEG (type = 1) và độ phân giải thấp để tiết kiệm băng thông
                        val mjpegSize = supportedSizes?.filter { it.type == 1 }
                            ?.sortedBy { it.width * it.height }
                            ?.firstOrNull { it.width >= 640 } 
                            ?: supportedSizes?.firstOrNull()

                        mjpegSize?.let {
                            Log.i(TAG, "Selected Preview Size: ${it.width}x${it.height} (Type: ${it.type})")
                            helper.setPreviewSize(it)
                        }

                        // Re-bind surface
                        textureView.surfaceTexture?.let {
                            helper.addSurface(it, false)
                        }

                        helper.startPreview()
                        
                        onCameraOpen(mapOf(
                            "slot" to cameraIndex, 
                            "device" to (device.productName ?: "Unknown"),
                            "width" to (mjpegSize?.width ?: 0),
                            "height" to (mjpegSize?.height ?: 0),
                            "type" to (mjpegSize?.type ?: 0)
                        ))
                    } catch (e: Exception) {
                        Log.e(TAG, "Preview config failed: ${e.message}")
                    }
                }
                
                override fun onCameraClose(device: UsbDevice) { Log.i(TAG, "Camera Closed") }
                override fun onDeviceClose(device: UsbDevice) {}
                override fun onDetach(device: UsbDevice) {}
                override fun onCancel(device: UsbDevice) {}
            })
        }
    }

    private fun startCamera() {
        val helper = cameraHelper ?: return
        try {
            val devices = helper.deviceList
            if (devices.isNullOrEmpty() || cameraIndex >= devices.size) {
                onCameraError(mapOf("reason" to "No UVC device at index $cameraIndex"))
                return
            }

            val device = devices[cameraIndex]
            Log.i(TAG, "Requesting Open: ${device.productName} (Index: $cameraIndex)")
            helper.selectDevice(device)
            helper.openCamera()
        } catch (e: Exception) {
            onCameraError(mapOf("reason" to (e.message ?: "Unknown error")))
        }
    }

    private fun restartCamera() {
        stopCamera()
        startCamera()
    }

    private fun stopCamera() {
        cameraHelper?.closeCamera()
    }

    override fun onDetachedFromWindow() {
        cameraHelper?.release()
        super.onDetachedFromWindow()
    }
}
