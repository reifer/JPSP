import { useEffect, useState } from 'react';
import { resolveAssetUrl } from '../../lib/api-client';

interface UserAvatarProps {
  nome: string;
  fotoUrl?: string | null;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<'sm' | 'md' | 'lg', string> = {
  sm: 'h-9 w-9 text-xs',
  md: 'h-11 w-11 text-sm',
  lg: 'h-16 w-16 text-lg',
};

function getInitials(nome: string): string {
  const parts = nome.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0]}${parts[parts.length - 1]![0]}`.toUpperCase();
}

export function UserAvatar({ nome, fotoUrl, size = 'md', className = '' }: UserAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const resolved = resolveAssetUrl(fotoUrl);

  useEffect(() => {
    setImgError(false);
  }, [fotoUrl]);

  if (resolved && !imgError) {
    return (
      <img
        src={resolved}
        alt={nome}
        onError={() => setImgError(true)}
        className={`${SIZE_CLASSES[size]} rounded-full object-cover border border-slate-200 shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={nome}
      className={`${SIZE_CLASSES[size]} rounded-full bg-primary/10 text-primary font-semibold flex items-center justify-center border border-primary/20 shrink-0 ${className}`}
    >
      {getInitials(nome)}
    </div>
  );
}
