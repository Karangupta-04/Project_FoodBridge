import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
  RefreshCw,
  CheckCircle2,
  X,
  AlertCircle,
  UploadCloud,
  ShieldCheck,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { validateVerificationImage } from '../../utils/imageSimilarity';

export function CameraCaptureModal({
  isOpen,
  title,
  subtitle,
  submitLabel,
  stageBadgeText,
  allowGalleryFallback = true,
  showNotesInput = false,
  initialNotes = '',
  notesPlaceholder = '',
  onClose,
  onSubmit,
}) {
  const { t } = useLanguage();
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);

  const [cameraState, setCameraState] = useState('requesting'); // 'requesting' | 'ready' | 'captured' | 'error'
  const [errorMsg, setErrorMsg] = useState('');
  const [capturedBlob, setCapturedBlob] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [notes, setNotes] = useState(initialNotes || '');
  const [submitting, setSubmitting] = useState(false);

  const stopStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const clearPreview = useCallback(() => {
    setCapturedBlob(null);
    setPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return '';
    });
  }, []);

  const startCamera = useCallback(async () => {
    stopStream();
    clearPreview();
    setErrorMsg('');
    setCameraState('requesting');

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
    ) {
      setCameraState('error');
      setErrorMsg(t('verificationCamera.cameraUnsupported'));
      return;
    }

    try {
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: true,
          audio: false,
        });
      }

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraState('ready');
    } catch (err) {
      setCameraState('error');
      if (err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError') {
        setErrorMsg(t('verificationCamera.permissionDenied'));
      } else {
        setErrorMsg(err?.message || t('verificationCamera.cameraUnavailable'));
      }
    }
  }, [clearPreview, stopStream, t]);

  useEffect(() => {
    if (!isOpen) {
      stopStream();
      clearPreview();
      return;
    }
    setNotes(initialNotes || '');
    startCamera();
    return () => {
      stopStream();
    };
  }, [isOpen, initialNotes, startCamera, stopStream, clearPreview]);

  if (!isOpen) return null;

  const handleCapture = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    const width = video.videoWidth || 960;
    const height = video.videoHeight || 720;
    const maxW = 1024;
    const scale = Math.min(1, maxW / width);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);

    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          setErrorMsg(t('verificationCamera.captureFailed'));
          return;
        }
        try {
          validateVerificationImage(blob);
          stopStream();
          const url = URL.createObjectURL(blob);
          setCapturedBlob(blob);
          setPreviewUrl(url);
          setCameraState('captured');
          setErrorMsg('');
        } catch (err) {
          setErrorMsg(err.message);
        }
      },
      'image/jpeg',
      0.88
    );
  };

  const handleFallbackFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      validateVerificationImage(file);
      stopStream();
      clearPreview();
      const url = URL.createObjectURL(file);
      setCapturedBlob(file);
      setPreviewUrl(url);
      setCameraState('captured');
      setErrorMsg('');
    } catch (err) {
      setErrorMsg(err.message);
    }
  };

  const handleRetake = () => {
    if (fileInputRef.current) fileInputRef.current.value = '';
    startCamera();
  };

  const handleConfirmSubmit = async () => {
    if (!capturedBlob) {
      setErrorMsg(t('verificationCamera.captureFirst'));
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      await onSubmit(capturedBlob, notes);
      stopStream();
      clearPreview();
      onClose();
    } catch (err) {
      setErrorMsg(err?.message || t('verificationCamera.submitFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    if (submitting) return;
    stopStream();
    clearPreview();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[1200] flex items-center justify-center overflow-y-auto bg-charcoal/65 p-4 backdrop-blur-sm">
      <div className="my-auto w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-elevated dark:border-slate-800 dark:bg-[#15201B]">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4 dark:border-slate-800">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-forest-600">
              <ShieldCheck className="h-3.5 w-3.5" />
              {stageBadgeText || t('verificationCamera.stageBadge')}
            </p>
            <h2 className="mt-0.5 text-lg font-extrabold text-charcoal">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-charcoal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6">
          {errorMsg && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 dark:border-slate-700">
            {cameraState === 'captured' && previewUrl ? (
              <img
                src={previewUrl}
                alt={t('verificationCamera.capturedPreviewAlt')}
                className="aspect-[4/3] w-full object-cover"
              />
            ) : (
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`aspect-[4/3] w-full object-cover ${
                  cameraState === 'ready' ? 'block' : 'hidden'
                }`}
              />
            )}

            {cameraState === 'requesting' && (
              <div className="flex aspect-[4/3] flex-col items-center justify-center gap-2 text-xs text-slate-300">
                <Camera className="h-8 w-8 animate-pulse text-forest-400" />
                <span>{t('verificationCamera.requestingPermission')}</span>
              </div>
            )}

            {cameraState === 'error' && (
              <div className="flex aspect-[4/3] flex-col items-center justify-center gap-3 p-6 text-center text-xs text-slate-300">
                <Camera className="h-9 w-9 text-amber-400" />
                <p className="max-w-xs text-slate-200">
                  {allowGalleryFallback
                    ? t('verificationCamera.fallbackPrompt')
                    : t('verificationCamera.liveCameraOnlyPrompt')}
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="btn-secondary py-1.5 text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t('verificationCamera.retryCamera')}
                  </button>
                  {allowGalleryFallback && (
                    <label className="btn-primary cursor-pointer py-1.5 text-xs">
                      <UploadCloud className="h-3.5 w-3.5" />
                      {t('verificationCamera.uploadFromCamera')}
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        capture="environment"
                        onChange={handleFallbackFileChange}
                        className="hidden"
                      />
                    </label>
                  )}
                </div>
              </div>
            )}

            <canvas ref={canvasRef} className="hidden" />
          </div>

          {showNotesInput && (
            <div className="mt-4">
              <label className="mb-1 block text-xs font-semibold text-charcoal">
                {t('verificationCamera.handoverNotesLabel')}
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={notesPlaceholder}
                className="input-field text-xs"
              />
            </div>
          )}

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              disabled={submitting}
              className="btn-secondary text-xs"
            >
              {t('common.cancel')}
            </button>

            <div className="flex flex-wrap gap-2">
              {cameraState === 'ready' && (
                <button
                  type="button"
                  onClick={handleCapture}
                  className="btn-primary text-xs"
                >
                  <Camera className="h-4 w-4" />
                  {t('verificationCamera.capturePhoto')}
                </button>
              )}

              {cameraState === 'captured' && (
                <>
                  <button
                    type="button"
                    onClick={handleRetake}
                    disabled={submitting}
                    className="btn-secondary text-xs"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    {t('verificationCamera.retake')}
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmSubmit}
                    disabled={submitting}
                    className="btn-primary text-xs"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {submitting
                      ? t('verificationCamera.submitting')
                      : submitLabel || t('verificationCamera.submitProof')}
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
