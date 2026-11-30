// Photos are shrunk on the phone before upload (saves storage and data).
export async function compressImage(file, max = 1280, quality = 0.8) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(img, 0, 0, w, h);
    const blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', quality));
    return blob || file;
  } finally { URL.revokeObjectURL(url); }
}

// Voice notes. iPhones record mp4/aac, most other browsers webm/opus; both play everywhere modern.
export const MAX_VOICE = 60;
export function canRecord() { return !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder); }

export async function startRecording(onTick, onAutoStop) {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks = []; let secs = 0;
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.start(250);
  const timer = setInterval(() => { secs++; onTick(secs); if (secs >= MAX_VOICE) onAutoStop(); }, 1000);
  return {
    stop: () => new Promise(res => {
      clearInterval(timer);
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const mime = rec.mimeType || type || 'audio/webm';
        res({ blob: new Blob(chunks, { type: mime }), secs: Math.max(1, secs), ext: mime.includes('mp4') ? 'm4a' : 'webm', mime: mime.split(';')[0] });
      };
      rec.state === 'inactive' ? rec.onstop() : rec.stop();
    }),
    cancel: () => { clearInterval(timer); try { rec.stop(); } catch {} stream.getTracks().forEach(t => t.stop()); },
  };
}
