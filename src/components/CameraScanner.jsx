import { useEffect, useRef, useState } from 'react';
import { Modal } from './ui.jsx';

const SAME_CODE_PAUSE = 1500;

export default function CameraScanner({ onScan, onClose, keepOpen }) {
  const video = useRef(null);
  const handler = useRef(onScan);
  const [error, setError] = useState('');
  const [last, setLast] = useState('');
  handler.current = onScan;

  useEffect(() => {
    let controls;
    let stopped = false;
    let previous = { code: '', at: 0 };
    (async () => {
      try {
        if (!navigator.mediaDevices) throw new Error('insecure');
        const { BrowserMultiFormatReader } = await import('@zxing/browser');
        const reader = new BrowserMultiFormatReader();
        const started = await reader.decodeFromConstraints(
          { video: { facingMode: 'environment' } },
          video.current,
          (result) => {
            if (!result || stopped) return;
            const code = result.getText();
            const now = Date.now();
            // The same code stays in view for many frames; count it once.
            const repeat = code === previous.code && now - previous.at < SAME_CODE_PAUSE;
            previous = { code, at: now };
            if (repeat) return;
            setLast(code);
            handler.current(code);
          },
        );
        if (stopped) started.stop();
        else controls = started;
      } catch (err) {
        if (stopped) return;
        setError(
          err.message === 'insecure'
            ? 'The camera only works over a secure (https) address.'
            : err.name === 'NotAllowedError'
              ? 'Camera access was refused. Allow it in your browser settings, then try again.'
              : 'No usable camera was found on this device.',
        );
      }
    })();
    return () => {
      stopped = true;
      controls?.stop();
    };
  }, []);

  return (
    <Modal title="Scan with camera" onClose={onClose}>
      {error ? <p className="notice bad">{error}</p> : <video ref={video} className="camera" muted playsInline />}
      <p className="muted" aria-live="polite">
        {last ? `Read ${last}` : error ? 'You can still type the code or use a USB scanner.' : 'Hold the barcode steady inside the picture.'}
      </p>
      {keepOpen && (
        <div className="actions"><button className="primary" onClick={onClose}>Done scanning</button></div>
      )}
    </Modal>
  );
}
