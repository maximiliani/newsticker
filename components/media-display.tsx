import { useState } from 'react';

import { AspectRatio } from '@/components/ui/aspect-ratio';
import { cn } from '@/lib/utils';

interface MediaDisplayProps {
  type: "image" | "video";
  src: string;
  alt?: string;
  className?: string;
}

export function MediaDisplay({ type, src, alt, className }: MediaDisplayProps) {
  const [hasError, setHasError] = useState(false);

  const handleError = () => {
    setHasError(true);
  };

  const handleLoad = () => {
    setHasError(false);
  };

  if (type === "video") {
    return (
      <AspectRatio ratio={1} className={cn('relative overflow-hidden', className)}>
        <video
          src={src}
          controls
          onError={handleError}
          onLoadedData={handleLoad}
          className="h-full w-full object-cover"
          preload="metadata"
        >
          Your browser does not support the video tag.
        </video>
        {hasError && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-200">
            <span className="text-gray-500">Failed to load video</span>
          </div>
        )}
      </AspectRatio>
    );
  }

  return (
    <AspectRatio ratio={1} className={cn('relative overflow-hidden', className)}>
      <img
        src={src}
        alt={alt || 'Media content'}
        onError={handleError}
        onLoad={handleLoad}
        className="h-full w-full object-cover"
      />
      {hasError && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-200">
          <span className="text-gray-500">Failed to load image</span>
        </div>
      )}
    </AspectRatio>
  );
}

// Instagram media with server-resolved URLs and client-side fallback support
interface InstagramMedia {
  /** Best available URL, resolved server-side (local CDN copy when downloaded, otherwise the Instagram URL). */
  url: string;
  /** Original Instagram URL, used as fallback when the primary URL fails to load. */
  fallbackUrl?: string;
  /** Poster frame for videos. */
  posterUrl?: string;
}

interface InstagramMediaProps {
  media: InstagramMedia;
  type: "image" | "video";
  alt?: string;
  className?: string;
}

export function InstagramMediaDisplay({ media, type, alt, className }: InstagramMediaProps) {
  // Create priority list of URLs to try
  const urlOptions = [media.url, media.fallbackUrl].filter(Boolean) as string[];

  // Remount the player when the resolved URL list changes (for example after
  // a realtime refresh replaces the media payload) so a post that had fallen
  // back to its secondary URL starts again from the new primary URL.
  return (
    <InstagramMediaPlayer
      key={urlOptions.join("\n")}
      urlOptions={urlOptions}
      posterUrl={media.posterUrl}
      type={type}
      alt={alt}
      className={className}
    />
  );
}

interface InstagramMediaPlayerProps {
  urlOptions: string[];
  posterUrl?: string;
  type: "image" | "video";
  alt?: string;
  className?: string;
}

function InstagramMediaPlayer({ urlOptions, posterUrl, type, alt, className }: InstagramMediaPlayerProps) {
  const [hasError, setHasError] = useState(false);
  const [currentUrlIndex, setCurrentUrlIndex] = useState(0);

  const currentUrl = urlOptions[currentUrlIndex] || urlOptions[0];

  const handleError = () => {
    // Try next URL option if available
    if (currentUrlIndex < urlOptions.length - 1) {
      setCurrentUrlIndex(currentUrlIndex + 1);
      setHasError(false);
    } else {
      setHasError(true);
    }
  };

  const handleLoad = () => {
    setHasError(false);
  };

  if (type === "video") {
    return (
      <AspectRatio ratio={1} className={cn('relative overflow-hidden', className)}>
        <video
          key={currentUrl} // Force re-render when URL changes
          src={currentUrl}
          controls
          muted
          loop
          onError={handleError}
          onLoadedData={handleLoad}
          className="h-full w-full object-cover"
          // preload="metadata"
          preload="none"
          poster={posterUrl}
        >
          Your browser does not support the video tag.
        </video>
        
        {hasError && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-200">
            <span className="text-gray-500">Failed to load video</span>
          </div>
        )}
      </AspectRatio>
    );
  }

  return (
    <AspectRatio ratio={1} className={cn('relative overflow-hidden', className)}>
      <img
        key={currentUrl} // Force re-render when URL changes
        src={currentUrl}
        alt={alt || 'Instagram media'}
        onError={handleError}
        onLoad={handleLoad}
        className="h-full w-full object-cover"
      />
      
      {hasError && (
        <div className="absolute inset-0 flex items-center justify-center bg-gray-200">
          <span className="text-gray-500">Failed to load image</span>
        </div>
      )}
    </AspectRatio>
  );
}