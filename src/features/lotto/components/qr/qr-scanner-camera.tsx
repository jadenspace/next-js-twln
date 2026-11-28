"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import jsQR from "jsqr";
import { Button } from "@/shared/ui/button";
import { SwitchCamera, RefreshCw, AlertCircle } from "lucide-react";

interface BarcodeDetectionResult {
  rawValue?: string;
}

interface BarcodeDetectorInstance {
  detect(source: ImageBitmapSource): Promise<BarcodeDetectionResult[]>;
}

interface BarcodeDetectorConstructor {
  new (options: { formats: string[] }): BarcodeDetectorInstance;
  getSupportedFormats(): Promise<string[]>;
}

function getNativeBarcodeDetector(): BarcodeDetectorConstructor | null {
  if (typeof window === "undefined") return null;
  const candidate = (
    window as unknown as { BarcodeDetector?: BarcodeDetectorConstructor }
  ).BarcodeDetector;
  return typeof candidate === "function" ? candidate : null;
}

interface QrScannerCameraProps {
  onScanSuccess: (qrCode: string) => void;
  onError?: (error: string) => void;
}

export function QrScannerCamera({
  onScanSuccess,
  onError,
}: QrScannerCameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">(
    "environment",
  );
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [hasNativeDetector, setHasNativeDetector] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const mountedRef = useRef(true);
  const onScanSuccessRef = useRef(onScanSuccess);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onScanSuccessRef.current = onScanSuccess;
  }, [onScanSuccess]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  // 네이티브 BarcodeDetector 지원 여부 확인 (미지원 브라우저에서는 jsQR 폴백 자동 사용)
  useEffect(() => {
    const Detector = getNativeBarcodeDetector();
    if (!Detector) {
      setHasNativeDetector(false);
      return;
    }
    Detector.getSupportedFormats()
      .then((formats) => {
        if (mountedRef.current) {
          setHasNativeDetector(formats.includes("qr_code"));
        }
      })
      .catch(() => {
        if (mountedRef.current) setHasNativeDetector(false);
      });
  }, []);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    setIsScanning(false);
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setErrorMessage(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const err = "이 브라우저에서는 카메라 접근을 지원하지 않습니다.";
      setErrorMessage(err);
      onErrorRef.current?.(err);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode,
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      });

      // getUserMedia 대기 중 언마운트된 경우 즉시 스트림 트랙 해제 (웹캠 누수 방지)
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.setAttribute("playsinline", "true");
        await videoRef.current.play();
        if (!mountedRef.current) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        setIsCameraActive(true);
        setIsScanning(true);
      }
    } catch (err: unknown) {
      if (!mountedRef.current) return;
      const errName = err instanceof Error ? err.name : "";
      let msg = "카메라를 시작할 수 없습니다.";
      if (
        errName === "NotAllowedError" ||
        errName === "PermissionDeniedError"
      ) {
        msg =
          "카메라 접근 권한이 거부되었습니다. 브라우저 설정에서 권한을 허용해주세요.";
      } else if (
        errName === "NotFoundError" ||
        errName === "DevicesNotFoundError"
      ) {
        msg = "사용 가능한 카메라를 찾을 수 없습니다.";
      }
      setErrorMessage(msg);
      onErrorRef.current?.(msg);
      setIsCameraActive(false);
    }
  }, [facingMode, stopCamera]);

  // 실시간 QR 스캔 루프 (네이티브 BarcodeDetector + 전 브라우저 호환 jsQR 폴백, ~6.6fps 쓰로틀)
  useEffect(() => {
    if (!isScanning || !isCameraActive) return;

    let nativeDetector: BarcodeDetectorInstance | null = null;
    if (hasNativeDetector) {
      const Detector = getNativeBarcodeDetector();
      if (Detector) {
        try {
          nativeDetector = new Detector({ formats: ["qr_code"] });
        } catch {
          nativeDetector = null;
        }
      }
    }

    if (!canvasRef.current) {
      canvasRef.current = document.createElement("canvas");
    }

    let isDetecting = false;

    const decodeCurrentFrame = async () => {
      const video = videoRef.current;
      if (
        !video ||
        video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
        video.videoWidth === 0 ||
        video.videoHeight === 0 ||
        isDetecting
      ) {
        return;
      }

      isDetecting = true;
      try {
        let rawValue: string | null = null;

        if (nativeDetector) {
          const barcodes = await nativeDetector.detect(video);
          rawValue = barcodes?.[0]?.rawValue ?? null;
        }

        // iOS Safari, Firefox, 데스크톱 크롬 등 BarcodeDetector 미지원 환경용 jsQR 디코딩
        if (!rawValue && canvasRef.current) {
          const canvas = canvasRef.current;
          const maxDim = 720;
          const scale = Math.min(
            1,
            maxDim / Math.max(video.videoWidth, video.videoHeight),
          );
          const w = Math.max(1, Math.floor(video.videoWidth * scale));
          const h = Math.max(1, Math.floor(video.videoHeight * scale));
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          const ctx = canvas.getContext("2d", { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            const imageData = ctx.getImageData(0, 0, w, h);
            const decoded = jsQR(imageData.data, w, h, {
              inversionAttempts: "dontInvert",
            });
            rawValue = decoded?.data ?? null;
          }
        }

        if (rawValue) {
          if (navigator.vibrate) {
            navigator.vibrate(100);
          }
          stopCamera();
          onScanSuccessRef.current(rawValue);
        }
      } catch {
        // 일시적 프레임 디코딩 실패 무시
      } finally {
        isDetecting = false;
      }
    };

    scanTimerRef.current = setInterval(() => {
      void decodeCurrentFrame();
    }, 150);

    return () => {
      if (scanTimerRef.current) {
        clearInterval(scanTimerRef.current);
        scanTimerRef.current = null;
      }
    };
  }, [isScanning, isCameraActive, hasNativeDetector, stopCamera]);

  useEffect(() => {
    mountedRef.current = true;
    void startCamera();
    return () => {
      mountedRef.current = false;
      stopCamera();
    };
  }, [startCamera, stopCamera]);

  const toggleFacingMode = () => {
    setFacingMode((prev) => (prev === "environment" ? "user" : "environment"));
  };

  return (
    <div className="relative w-full max-w-md mx-auto aspect-[3/4] bg-black rounded-2xl overflow-hidden shadow-2xl flex flex-col items-center justify-center border border-border">
      <video
        ref={videoRef}
        className="w-full h-full object-cover"
        autoPlay
        playsInline
        muted
      />

      {isCameraActive && (
        <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center p-6">
          <div className="relative w-64 h-64 border-2 border-primary/80 rounded-2xl overflow-hidden shadow-[0_0_0_9999px_rgba(0,0,0,0.5)]">
            <div className="absolute top-0 left-0 w-6 h-6 border-t-4 border-l-4 border-primary rounded-tl-lg" />
            <div className="absolute top-0 right-0 w-6 h-6 border-t-4 border-r-4 border-primary rounded-tr-lg" />
            <div className="absolute bottom-0 left-0 w-6 h-6 border-b-4 border-l-4 border-primary rounded-bl-lg" />
            <div className="absolute bottom-0 right-0 w-6 h-6 border-b-4 border-r-4 border-primary rounded-br-lg" />

            <div className="absolute left-0 right-0 h-1 bg-gradient-to-r from-transparent via-primary to-transparent shadow-[0_0_12px_#3b82f6] animate-scan-y" />
          </div>

          <p className="mt-8 text-xs md:text-sm font-medium text-white/90 bg-black/60 backdrop-blur-md px-4 py-2 rounded-full shadow-lg">
            복권 상단의 QR코드를 사각형 안에 비춰주세요
          </p>
        </div>
      )}

      {errorMessage && (
        <div className="absolute inset-0 bg-background/95 p-6 flex flex-col items-center justify-center text-center space-y-4">
          <div className="p-3 bg-destructive/10 text-destructive rounded-full">
            <AlertCircle className="w-8 h-8" />
          </div>
          <h4 className="font-bold text-base text-foreground">
            카메라 연결 실패
          </h4>
          <p className="text-xs text-muted-foreground max-w-xs">
            {errorMessage}
          </p>
          <Button
            onClick={() => void startCamera()}
            variant="outline"
            size="sm"
            className="gap-2"
          >
            <RefreshCw className="w-4 h-4" /> 다시 시도
          </Button>
        </div>
      )}

      {isCameraActive && (
        <div className="absolute bottom-4 inset-x-0 flex justify-center items-center gap-3 px-4 pointer-events-auto">
          <Button
            size="sm"
            variant="secondary"
            className="bg-black/60 hover:bg-black/80 text-white backdrop-blur-md border border-white/20 rounded-full gap-1.5 text-xs"
            onClick={toggleFacingMode}
          >
            <SwitchCamera className="w-3.5 h-3.5" />
            카메라 전환
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="bg-black/60 hover:bg-black/80 text-white backdrop-blur-md border border-white/20 rounded-full gap-1.5 text-xs"
            onClick={() => void startCamera()}
          >
            <RefreshCw className="w-3.5 h-3.5" />
            재연결
          </Button>
        </div>
      )}
    </div>
  );
}
