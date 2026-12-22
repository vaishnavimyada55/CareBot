import { useEffect, useRef, useState } from 'react'
import {
  createDetector,
  movenet,
  SupportedModels,
  type Pose,
  type PoseDetector,
} from '@tensorflow-models/pose-detection'
import '@tensorflow/tfjs-backend-webgl'
import * as tf from '@tensorflow/tfjs-core'
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  LoaderCircle,
  PhoneCall,
  ShieldCheck,
  Video,
  WifiOff,
} from 'lucide-react'

type CameraFallDetectionProps = {
  onFallDetected: () => void
  onSafe: () => void
  onCallHelp: () => void
  onStatusChange: (active: boolean) => void
}

type Point = {
  x: number
  y: number
  score: number
}

type PoseSample = {
  hipY: number
  timestamp: number
}

const FALL_RESPONSE_SECONDS = 15

function pointFor(pose: Pose, name: string): Point | null {
  const point = pose.keypoints.find((keypoint) => keypoint.name === name)
  if (!point || (point.score ?? 0) < 0.25) return null
  return {
    x: point.x,
    y: point.y,
    score: point.score ?? 0,
  }
}

function midpoint(first: Point, second: Point): Point {
  return {
    x: (first.x + second.x) / 2,
    y: (first.y + second.y) / 2,
    score: Math.min(first.score, second.score),
  }
}

function detectPossibleFall(
  pose: Pose,
  frameHeight: number,
  previous: PoseSample | null,
  now: number,
): { detected: boolean; nextSample: PoseSample | null } {
  const leftShoulder = pointFor(pose, 'left_shoulder')
  const rightShoulder = pointFor(pose, 'right_shoulder')
  const leftHip = pointFor(pose, 'left_hip')
  const rightHip = pointFor(pose, 'right_hip')

  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) {
    return { detected: false, nextSample: null }
  }

  const shoulders = midpoint(leftShoulder, rightShoulder)
  const hips = midpoint(leftHip, rightHip)
  const torsoX = Math.abs(shoulders.x - hips.x)
  const torsoY = Math.abs(shoulders.y - hips.y)
  const bodyAngle = Math.atan2(torsoX, Math.max(torsoY, 1)) * (180 / Math.PI)
  const hipIsLow = hips.y > frameHeight * 0.58
  const bodyIsHorizontal = bodyAngle > 36

  const nextSample = { hipY: hips.y, timestamp: now }
  if (!previous) {
    return { detected: false, nextSample }
  }

  const elapsed = now - previous.timestamp
  const downwardDrop = hips.y - previous.hipY
  const rapidDownwardMovement =
    elapsed > 80 && elapsed < 900 && downwardDrop > frameHeight * 0.1

  return {
    detected: rapidDownwardMovement && hipIsLow && bodyIsHorizontal,
    nextSample,
  }
}

function permissionErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === 'NotAllowedError') {
      return 'Camera permission was not granted. Allow camera access in your browser settings and try again.'
    }
    if (error.name === 'NotFoundError') {
      return 'No webcam was found on this Mac. Connect a camera and try again.'
    }
    if (error.name === 'NotReadableError') {
      return 'The webcam is in use by another application. Close it and try again.'
    }
  }
  return 'The webcam could not be started. Check camera permissions and try again.'
}

export default function CameraFallDetection({
  onFallDetected,
  onSafe,
  onCallHelp,
  onStatusChange,
}: CameraFallDetectionProps) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const detectorRef = useRef<PoseDetector | null>(null)
  const animationRef = useRef<number | null>(null)
  const previousPoseRef = useRef<PoseSample | null>(null)
  const lastDetectionRef = useRef(0)
  const activeRef = useRef(false)
  const alertOpenRef = useRef(false)
  const [isStarting, setIsStarting] = useState(false)
  const [isActive, setIsActive] = useState(false)
  const [error, setError] = useState('')
  const [alertOpen, setAlertOpen] = useState(false)
  const [escalated, setEscalated] = useState(false)
  const [secondsLeft, setSecondsLeft] = useState(FALL_RESPONSE_SECONDS)
  const [movementStatus, setMovementStatus] = useState('Waiting for camera')

  useEffect(() => {
    onStatusChange(isActive)
  }, [isActive, onStatusChange])

  useEffect(() => {
    if (!alertOpen) return
    const timer = window.setInterval(() => {
      setSecondsLeft((current) => {
        if (current <= 1) {
          window.clearInterval(timer)
          setEscalated(true)
          return 0
        }
        return current - 1
      })
    }, 1000)
    return () => window.clearInterval(timer)
  }, [alertOpen])

  function stopCamera() {
    activeRef.current = false
    if (animationRef.current !== null) {
      window.cancelAnimationFrame(animationRef.current)
      animationRef.current = null
    }
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    detectorRef.current?.dispose()
    detectorRef.current = null
    previousPoseRef.current = null
    setIsActive(false)
    setMovementStatus('Camera inactive')
  }

  useEffect(() => {
    return () => {
      activeRef.current = false
      if (animationRef.current !== null) {
        window.cancelAnimationFrame(animationRef.current)
      }
      streamRef.current?.getTracks().forEach((track) => track.stop())
      detectorRef.current?.dispose()
    }
  }, [])

  async function startCamera() {
    if (isStarting || isActive) return
    setIsStarting(true)
    setError('')
    setMovementStatus('Requesting camera permission...')

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new DOMException(
          'Camera access is not supported by this browser.',
          'NotSupportedError',
        )
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      })
      streamRef.current = stream

      const video = videoRef.current
      if (!video) throw new Error('Camera preview is unavailable.')
      video.srcObject = stream
      await video.play()

      setMovementStatus('Loading pose detection model...')
      await tf.setBackend('webgl')
      await tf.ready()
      const detector = await createDetector(SupportedModels.MoveNet, {
        modelType: movenet.modelType.SINGLEPOSE_LIGHTNING,
        enableSmoothing: true,
      })
      detectorRef.current = detector
      activeRef.current = true
      setIsActive(true)
      setMovementStatus('Monitoring movement')
      previousPoseRef.current = null
      lastDetectionRef.current = 0

      const analyzeFrame = async () => {
        if (!activeRef.current || !videoRef.current || !detectorRef.current) return
        const videoElement = videoRef.current
        if (videoElement.readyState >= 2) {
          try {
            const poses = await detectorRef.current.estimatePoses(videoElement, {
              flipHorizontal: true,
            })
            const pose = poses[0]
            if (pose) {
              const now = performance.now()
              const result = detectPossibleFall(
                pose,
                videoElement.videoHeight || 480,
                previousPoseRef.current,
                now,
              )
              previousPoseRef.current = result.nextSample
              setMovementStatus(
                result.detected ? 'Possible rapid movement detected' : 'Monitoring movement',
              )

              if (
                result.detected &&
                now - lastDetectionRef.current > 10_000 &&
                !alertOpenRef.current
              ) {
                lastDetectionRef.current = now
                alertOpenRef.current = true
                setSecondsLeft(FALL_RESPONSE_SECONDS)
                setEscalated(false)
                setAlertOpen(true)
                onFallDetected()
              }
            }
          } catch (analysisError) {
            console.error('Pose analysis failed', analysisError)
            setError('Movement analysis paused. Restart the camera to try again.')
            stopCamera()
            return
          }
        }
        animationRef.current = window.requestAnimationFrame(analyzeFrame)
      }

      animationRef.current = window.requestAnimationFrame(analyzeFrame)
    } catch (cameraError) {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      setIsActive(false)
      setMovementStatus('Camera inactive')
      setError(permissionErrorMessage(cameraError))
    } finally {
      setIsStarting(false)
    }
  }

  function markSafe() {
    alertOpenRef.current = false
    setAlertOpen(false)
    setEscalated(false)
    onSafe()
  }

  function callForHelp() {
    alertOpenRef.current = false
    setAlertOpen(false)
    setEscalated(false)
    onCallHelp()
  }

  return (
    <section className="camera-detection-card">
      <div className="camera-card-header">
        <div>
          <span className="camera-icon"><Video size={24} /></span>
          <div>
            <h3>AI webcam fall detection</h3>
            <p>Pose-based movement analysis in your browser</p>
          </div>
        </div>
        <span className={`detection-status ${isActive ? 'active' : ''}`}>
          <span />
          {isActive ? 'Active' : 'Inactive'}
        </span>
      </div>

      <div className="camera-card-body">
        <div className="camera-preview">
          <video ref={videoRef} muted playsInline aria-label="Live webcam preview" />
          {!isActive && (
            <div className="camera-placeholder">
              <CameraOff size={34} />
              <strong>Camera is off</strong>
              <span>Start only when you are ready</span>
            </div>
          )}
          {isActive && (
            <div className="camera-live-label">
              <span /> LIVE · PRIVATE
            </div>
          )}
        </div>

        <div className="camera-controls">
          <div className="camera-control-copy">
            <h4>{isActive ? movementStatus : 'Permission required'}</h4>
            <p>
              CareBot analyzes body pose locally in your browser. Video is not uploaded or saved.
            </p>
          </div>

          {error && (
            <div className="camera-error" role="alert">
              <WifiOff size={18} />
              <span>{error}</span>
            </div>
          )}

          <div className="camera-buttons">
            {!isActive ? (
              <button className="primary-button" onClick={startCamera} disabled={isStarting}>
                {isStarting ? <LoaderCircle size={19} className="spin" /> : <Camera size={19} />}
                {isStarting ? 'Starting...' : 'Start webcam monitoring'}
              </button>
            ) : (
              <button className="ghost-button" onClick={stopCamera}>
                <CameraOff size={19} /> Stop monitoring
              </button>
            )}
          </div>

          <div className="camera-safety-note">
            <ShieldCheck size={17} />
            <span>
              Assistive prototype only. It does not replace emergency services or a real medical alert system.
            </span>
          </div>
        </div>
      </div>

      {alertOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="camera-fall-title">
          <div className="camera-alert-modal">
            <span className="camera-alert-icon"><AlertTriangle size={36} /></span>
            <span className="demo-pill">AI POSE ANALYSIS</span>
            <h2 id="camera-fall-title">Possible Fall Detected!</h2>
            <p>
              The webcam pose analysis identified a rapid downward movement and a possible fallen posture.
            </p>

            {escalated ? (
              <div className="escalation-reminder" role="alert">
                <AlertTriangle size={20} />
                <div>
                  <strong>No response received</strong>
                  <span>Please contact your emergency contact or call 112 if you need help.</span>
                </div>
              </div>
            ) : (
              <div className="response-countdown">
                <span>Response time</span>
                <strong>{secondsLeft}s</strong>
              </div>
            )}

            <div className="camera-alert-actions">
              <button className="safe-button" onClick={markSafe}>
                <CheckCircle2 size={21} /> I’m Safe
              </button>
              <button className="danger-button" onClick={callForHelp}>
                <PhoneCall size={21} /> Call for Help
              </button>
            </div>
            <small>
              This is an assistive alert. Confirm a call before your device opens the dialer.
            </small>
          </div>
        </div>
      )}
    </section>
  )
}
