import { useEffect, useState } from 'react';
import { Pill } from 'lucide-react';
import {
  fetchCareFileBlobUrl,
  isProtectedDocumentPath,
  sanitizeSafeUrl,
} from '../lib/supabase';

interface MedicationImageProps {
  src?: string;
  alt: string;
  className?: string;
}

export function MedicationImage({ src, alt, className = '' }: MedicationImageProps) {
  const [failed, setFailed] = useState(false);
  const [resolvedSrc, setResolvedSrc] = useState('');
  const raw = src?.trim() || '';
  const isProtected = raw ? isProtectedDocumentPath(raw) : false;
  const safeSrc = isProtected ? raw : sanitizeSafeUrl(raw);

  useEffect(() => {
    let active = true;
    let objectUrlToRevoke = '';
    setFailed(false);

    if (!safeSrc) {
      setResolvedSrc('');
      return;
    }

    if (isProtected) {
      setResolvedSrc('');
      fetchCareFileBlobUrl(safeSrc)
        .then(({ objectUrl }) => {
          if (!active) {
            URL.revokeObjectURL(objectUrl);
            return;
          }
          objectUrlToRevoke = objectUrl;
          setResolvedSrc(objectUrl);
        })
        .catch(() => {
          if (active) setFailed(true);
        });
    } else {
      setResolvedSrc(safeSrc);
    }

    return () => {
      active = false;
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
    };
  }, [safeSrc, isProtected]);

  if (!safeSrc || !resolvedSrc || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br from-blue-50 via-slate-50 to-emerald-50 text-slate-600 p-4 ${className}`}
        role="img"
        aria-label={alt}
      >
        <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center mb-2 text-blue-600">
          <Pill className="w-6 h-6" />
        </div>
        <span className="text-xs font-medium text-slate-600 text-center line-clamp-2 max-w-[16ch]">
          {alt}
        </span>
      </div>
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
