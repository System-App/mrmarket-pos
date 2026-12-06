import { useEffect, useRef, useState } from 'preact/hooks';
import { Camera, CameraOff } from 'lucide-preact';
import { scanner } from '../../services/scanner';
import { Dialog, Spinner } from './ui';

/**
 * Reads a barcode or QR code with the laptop camera, for when the scanner is
 * broken or missing. The code goes through the normal scan path, so every
 * screen handles it exactly like a scanner read.
 */
export function CameraScanDialog({ onClose }: { onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<'starting' | 'running' | 'error'>('starting');
  const [error, setError] = useState('');

  useEffect(() => {
    let stop: (() => void) | null = null;
    let done = false;
    (async () => {
      try {
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        const reader = new BrowserMultiFormatReader();
        const controls = await reader.decodeFromVideoDevice(undefined, video.current!, (result) => {
          if (!result || done) return;
          done = true;
          const text = result.getText();
          controls.stop();
          onClose();
          // Let the dialog close first, so the screen underneath takes the scan.
          setTimeout(() => scanner.emit(text, 0, 'camera'), 50);
        });
        stop = () => controls.stop();
        if (done) controls.stop();
        else setState('running');
      } catch (e) {
        const name = (e as { name?: string })?.name;
        setError(name === 'NotAllowedError' ? 'ڕێگە بە کامێرا نەدرا. لە Chrome ڕێگەی کامێرا بدە.' : name === 'NotFoundError' ? 'هیچ کامێرایەک نەدۆزرایەوە' : String((e as Error)?.message ?? e));
        setState('error');
      }
    })();
    return () => {
      done = true;
      stop?.();
    };
  }, []);

  return (
    <Dialog title="سکان بە کامێرا" icon={<Camera size={22} color="var(--blue)" />} onClose={onClose} closeOnBackdrop>
      <div class="camera-box">
        <video ref={video} muted playsInline />
        {state === 'running' && <div class="camera-frame" />}
        {state === 'starting' && (
          <div class="camera-msg">
            <Spinner size={28} />
          </div>
        )}
        {state === 'error' && (
          <div class="camera-msg">
            <CameraOff size={36} />
            <div>{error}</div>
          </div>
        )}
      </div>
      <div class="hint" style={{ marginTop: 10 }}>
        بارکۆد یان QR بخە بەردەم کامێراکە، بە ڕووناکی باش و بێ لەرزین.
      </div>
    </Dialog>
  );
}
