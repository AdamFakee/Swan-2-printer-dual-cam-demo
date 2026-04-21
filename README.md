# Nền tảng Dual UVC Camera (Expo / iMin Swan 2)

Dự án này được xây dựng trên nền tảng **Expo** (Sử dụng Dev Client), cho phép tích hợp các module Native mạnh mẽ để xử lý phần cứng camera USB.

## Mục lục
- [0. Tóm tắt ý tưởng](#0-tóm-tắt-ý-tưởng)
- [1. Công nghệ sử dụng](#1-công-nghệ-sử-dụng-technology-stack)
- [2. Ý tưởng cốt lõi](#2-ý-tưởng-cốt-lõi-design-philosophy)
- [3. Luồng xử lý chi tiết](#3-luồng-xử-lý-chi-tiết-detailed-flows)
- [4. Các điểm cần lưu ý](#4-các-điểm-cần-lưu-ý-limitations--constraints)
- [5. Hướng dẫn cài đặt & Chạy dự án](#5-hướng-dẫn-cài-đặt--chạy-dự-án-setup-guide)

## 0. Tóm tắt ý tưởng 

Để hiểu tại sao chúng ta phải làm phức tạp như vậy, hãy tưởng tượng:
*   **Cách làm mặc định của Android:** Giống như một **ông bảo vệ khó tính** đứng ở cửa chính của tòa nhà. Ông ấy có quy định: "Mỗi lần chỉ cho phép 1 người được vào xem video". Nếu bạn muốn xem camera thứ 2, ông ấy sẽ chặn bạn lại ngay lập tức (Đây là giới hạn về mặt phần cứng).
*   **Giải pháp của chúng ta (Native UVC):** Chúng ta không đi qua cửa chính nữa. Chúng ta tự xây một **"cửa phụ bí mật"** thông qua cổng USB để đi thẳng vào trong phòng máy. Nhờ đi cửa riêng, chúng ta không bị ông bảo vệ kia nhìn thấy và có thể thoải mái dẫn bao nhiêu người vào tùy thích (xem nhiều camera cùng lúc).

**Nói cách ngắn gọn:** Chúng ta bỏ qua hệ thống quản lý Camera của điện thoại và thực hiện **đọc dữ liệu trực tiếp từ cổng USB** để tự mình điều khiển thiết bị bằng "đường riêng".

### Các bước xử lý đơn giản:
1.  **Nhận dạng:** App liệt kê các thiết bị đang cắm vào cổng USB và tìm xem cái nào là Camera.
2.  **Tạo khung (Preview):** App tạo ra một cái "khung ảnh" trống trên màn hình giao diện.
3.  **Đọc dữ liệu trực tiếp:** App dùng một bộ driver riêng (Native Lib) để **đọc dữ liệu thô (raw data) trực tiếp từ cổng USB**.
4.  **Kết nối và Phát hình:** Nối dữ liệu vừa đọc được thẳng vào cái khung ảnh đã tạo. Yêu cầu camera gửi dữ liệu ở định dạng nhẹ (MJPEG) để 2 camera có thể chạy chung một lúc mà không làm tắc đường truyền.

## 1. Công nghệ sử dụng (Technology Stack)
Hệ thống được xây dựng dựa trên sự kết hợp giữa mã nguồn Java/Kotlin và mã nguồn Native (C/C++):
- **Core Library:** `libuvc` tích hợp `libusb` - Cho phép điều khiển thiết bị video USB ở tầng User-space mà không cần driver của hệ điều hành.
- **JNI (Java Native Interface):** Cầu nối giữa driver C++ (xử lý byte-stream từ USB) và JVM của Android.
- **Expo Modules API:** Cung cấp giao diện TypeScript hiện đại để giao tiếp với mã nguồn Kotlin.
- **MJPEG (Motion JPEG):** Giải pháp nén frame ngay tại cấp độ phần cứng camera để tối ưu hóa băng thông truyền tải.

## 2. Ý tưởng cốt lõi (Design Philosophy)

### 2.1 Bypassing HAL (Tại sao và Như thế nào?)
Android truyền thống sử dụng `Camera2 HAL` để quản lý các thiết bị camera. Tuy nhiên, HAL của iMin Swan 2 được thiết kế theo hướng **Exclusive Access** (Truy cập độc quyền). Khi một session được mở, session khác sẽ bị block ở mức kernel.
**Ý tưởng:** Coi Camera như một thiết bị USB ngoại vi thông thường thay vì một "Camera System". Bằng cách này, ứng dụng trực tiếp nói chuyện với cổng USB qua `libusb`, bypass hoàn toàn sự quản lý của Android OS HAL.

### 2.2 Quản lý tài nguyên USB Bus
Trên máy POS, controller USB thường có giới hạn về băng thông. 
- **MJPEG over YUYV:** YUYV 640x480 tốn ~18MB/s. 2 cam sẽ tốn ~36MB/s, vượt quá thực tế ổn định của bus. MJPEG giảm con số này xuống còn ~2-4MB/s, cho phép chạy đa luồng ổn định.
- **Resolution Control:** Chỉ định mức 640x480 để cân bằng giữa độ nét và độ trễ (latency).

## 3. Luồng xử lý chi tiết (Detailed Flows)

### 3.1 Luồng khởi tạo và Kết nối (Connection Flow)
```mermaid
sequenceDiagram
    participant JS as React Native (JS)
    participant Module as Expo Native Module
    participant Monitor as USBMonitor (Native)
    participant Driver as libuvc (C++)

    JS->>Module: getConnectedUsbDevices()
    Module->>Monitor: Scan USB Bus (Device Class 239)
    Monitor-->>JS: Trả về danh sách VID/PID & Product Name
    
    JS->>Module: Mount View (Slot 1) với cameraIndex 0
    Module->>Monitor: requestPermission(device)
    Monitor->>Monitor: Hiển thị Dialog cấp quyền USB (nếu cần)
    Monitor-->>Module: onDeviceOpen(UsbControlBlock)
```

### 3.2 Luồng phát luồng Video (Streaming Flow)
Hệ thống sử dụng cơ chế **Native Surface Binding**:
1. **TextureView (UI):** Tạo ra một `SurfaceTexture` trong bộ nhớ đồ họa (GPU).
2. **Surface Injection:** Native View chuyển reference của Surface này xuống cho `libuvc` thông qua lệnh `addSurface()`.
3. **Hardware-to-Surface Rendering:** Driver native nhận MJPEG stream từ USB, giải nén và vẽ trực tiếp (Direct Rendering) lên Surface mà không thông qua bất kỳ API trung gian nào của Android Camera Server. Điều này giúp giảm thiểu độ trễ và tránh được các filter kiểm tra của HAL.

```mermaid
sequenceDiagram
    participant View as IminUsbCameraView
    participant Helper as CameraHelper (UVCAndroid)
    participant Cam as Hardware Camera

    View->>Helper: selectDevice(device)
    View->>Helper: openCamera()
    Helper-->>View: onCameraOpen() Callback
    
    View->>Helper: getSupportedSizeList()
    View->>View: Filter MJPEG (Type 1) & 640x480
    View->>Helper: setPreviewSize(size)
    View->>Helper: addSurface(TextureView)
    View->>Helper: startPreview()
    
    Cam-->>Helper: MJPEG Byte Stream
    Helper->>View: Render to TextureView (GPU)
```

### 3.3 Chiến lược xử lý đồng thời (Concurrency Strategy)
Để tránh tình trạng "In-rush current" (dòng điện tăng đột ngột khi 2 cam cùng khởi động) hoặc xung đột đàm phán bus:
1. **Giai đoạn 1:** Mở Camera 1 ngay khi ứng dụng focus.
2. **Giai đoạn 2 (Staged Delay):** Chờ 2000ms (Chưa test thời gian delay tối ưu) để Camera 1 ổn định luồng và Controller USB hoàn tất việc cấp phát băng thông.
3. **Giai đoạn 3:** Mở Camera 2.
4. **Giai đoạn 4 (Keep-Alive):** Sử dụng chiến lược `mountKey` để giữ cho `TextureView` không bị unmount khi thay đổi state, giúp duy trì Hardware Link ổn định.

## 4. Các điểm cần lưu ý (Limitations & Constraints)
- **Power Delivery:** Nếu sử dụng thêm hub USB ngoài, hãy đảm bảo Hub có cấp nguồn riêng để tránh lỗi "Device Disconnected" do sụt áp khi 2 cam cùng chạy.
- **Android Permissions:** Cần quyền `USB_PERMISSION`. Lớp Native đã tự động xử lý việc yêu cầu quyền này mỗi khi mở thiết bị.

## 5. Hướng dẫn cài đặt & Chạy dự án (Setup Guide)

**Lưu ý:** Do dự án sử dụng Driver Native tùy chỉnh thông qua Expo Native Modules, bạn **không thể** sử dụng ứng dụng Expo Go thông thường. Bạn phải build một bản Dev Client riêng theo hướng dẫn dưới đây.

### Bước 1: Cài đặt Dependencies
```bash
yarn install
```

### Bước 2: Build bản Native (Cần máy tính Windows/Mac có cài Android Studio)
Đảm bảo bạn đã cắm thiết bị iMin Swan 2 vào máy tính qua cổng ADB (hoặc dùng wifi ADB).
```bash
npx expo run:android
```
*Lưu ý: Quá trình build lần đầu có thể mất 5-10 phút để tải Gradle và các thư viện Native.*

### Bước 3: Cấp quyền và Chạy
1. Mở ứng dụng trên máy iMin.
2. Khi có hộp thoại hỏi **"Allow app to access USB device?"**, hãy tick vào ô **"Always open..."** và chọn **OK**.
3. App sẽ tự động nhận diện 2 camera và bắt đầu luồng streaming.

### Lưu ý quan trọng:
- Dự án này được tối ưu cho màn hình Landscape (nằm ngang) của máy POS iMin.
- Luôn cắm các camera USB và thiết bị ngoại vi trước khi mở màn hình "Dual Camera" để hệ thống quét thiết bị chính xác nhất.

