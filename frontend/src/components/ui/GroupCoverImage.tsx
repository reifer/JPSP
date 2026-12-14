import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { resolveAssetUrl } from '../../lib/api-client';

interface GroupCoverImageProps {
  nome: string;
  capaUrl?: string | null;
  className?: string;
}

export function GroupCoverImage({ nome, capaUrl, className = '' }: GroupCoverImageProps) {
  const [imgError, setImgError] = useState(false);
  const resolved = resolveAssetUrl(capaUrl);

  useEffect(() => {
    setImgError(false);
  }, [capaUrl]);

  if (resolved && !imgError) {
    return (
      <img
        src={resolved}
        alt={`Capa do grupo ${nome}`}
        onError={() => setImgError(true)}
        className={`w-full h-36 object-cover rounded-xl border border-slate-200 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={`Capa padrão de ${nome}`}
      className={`w-full h-36 rounded-xl border border-slate-200 bg-gradient-to-br from-primary/15 via-slate-100 to-primary/5 flex flex-col items-center justify-center gap-1.5 text-primary ${className}`}
    >
      <Users className="h-7 w-7 opacity-80" />
      <span className="text-xs font-semibold tracking-wide text-slate-600 px-3 truncate max-w-full">
        {nome || 'Grupo'}
      </span>
    </div>
  );
}
