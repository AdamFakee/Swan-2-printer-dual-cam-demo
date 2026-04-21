import { AppHeader, Button, Container } from '@/shared/components/ui'
import { useIsFocused } from '@react-navigation/native'
import { Redirect, useRouter } from 'expo-router'
import { RotateCw } from 'lucide-react-native'
import React, { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import {
  Camera as VisionCamera,
  useCameraDevices,
  useCameraPermission,
} from 'react-native-vision-camera'

export default function CameraScreen() {
  return <Redirect href="/dual" />

  const router = useRouter()
  const camera = useRef<any>(null)
  const isFocused = useIsFocused()
  const { hasPermission, requestPermission } = useCameraPermission()
  const [deviceIndex, setDeviceIndex] = useState(0)
  // Camera chỉ active khi màn hình này đang được focus
  const isActive = isFocused

  const devices = useCameraDevices()
  const device = devices[deviceIndex]

  useEffect(() => {
    console.log(`Cameras found: ${devices.length}`)
    devices.forEach((d, index) => {
      console.log(`Camera ${index}: id=${d.id}, pos=${d.position}, name=${d.name}`)
    })
  }, [devices])

  useEffect(() => {
    if (device) {
      console.log('Current selected device ID:', device.id)
    }
  }, [device])

  const toggleCamera = () => {
    if (devices.length > 1) {
      setDeviceIndex((prev) => (prev + 1) % devices.length)
    } else {
      console.log('No other camera to switch to.')
    }
  }

  useEffect(() => {
    if (!hasPermission) {
      requestPermission()
    }
  }, [hasPermission, requestPermission])

  if (!hasPermission) {
    return (
      <SafeAreaView className="flex-1 bg-background-white">
        <AppHeader title="Camera" showLeftButton={true} onLeftPress={() => router.back()} />
        <Container centered className="p-xl flex-1">
          <Text className="text-heading mb-2 text-center font-bold text-primary">
            Permission Required
          </Text>
          <Text className="text-desc mb-6 text-center text-text-secondary">
            VisionCamera needs access to your camera to work.
          </Text>
          <Button label="Grant Permission" onPress={requestPermission} />
        </Container>
      </SafeAreaView>
    )
  }

  if (device == null) {
    return (
      <SafeAreaView className="flex-1 bg-background-white">
        <AppHeader title="Camera" showLeftButton={true} onLeftPress={() => router.back()} />
        <Container centered className="flex-1">
          <Text className="text-desc text-text-secondary">No camera device found.</Text>
        </Container>
      </SafeAreaView>
    )
  }

  // Ép kiểu sang any để tránh xung đột kiểu với Expo CameraViewProps
  const CameraComponent = VisionCamera as any

  return (
    <View className="flex-1 bg-black">
      <CameraComponent
        ref={camera}
        style={StyleSheet.absoluteFill}
        device={device}
        isActive={isActive}
        photo={true}
      />
      <SafeAreaView className="flex-1" edges={['top', 'bottom']}>
        <AppHeader
          title="Vision Camera"
          variant="white"
          showLeftButton={true}
          onLeftPress={() => router.back()}
          rightIcon={<RotateCw size={24} color="red" />}
          onRightPress={() => router.push('/dual')}
        />
        <View className="flex-1" />
        <View className="px-xl flex-row items-center justify-between pb-10">
          <View className="h-12 w-12" />
          <View className="rounded-full bg-white/20 p-2 backdrop-blur-md">
            <TouchableOpacity
              className="h-16 w-16 items-center justify-center rounded-full border-4 border-white"
              activeOpacity={0.7}
            >
              <View className="h-12 w-12 rounded-full bg-white" />
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            onPress={toggleCamera}
            className="h-12 w-12 items-center justify-center rounded-full bg-white/20 backdrop-blur-md"
            activeOpacity={0.7}
          >
            <RotateCw size={24} color="white" />
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </View>
  )
}
