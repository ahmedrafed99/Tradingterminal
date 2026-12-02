import { useEffect, useState } from 'react';
import { AUTH_ARTWORK_IMAGES, AUTH_SLIDE_MS, AUTH_SLIDE_FADE_MS } from '../../constants/brand';
import { AUTH_IMAGE_SRC } from './authImages';

/** Dark shade so the panel text stays readable over any photo. */
const SHADE = 'linear-gradient(to bottom, rgba(10,12,20,0.82) 0%, rgba(10,12,20,0.7) 60%, rgba(10,12,20,0.35) 100%)';

/** Background photos that cross-fade one after another, starting from a random one. */
export function AuthSlideshow() {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * AUTH_ARTWORK_IMAGES.length));

  useEffect(() => {
    const timer = setInterval(() => setIndex((i) => (i + 1) % AUTH_ARTWORK_IMAGES.length), AUTH_SLIDE_MS);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="absolute inset-0 pointer-events-none" aria-hidden>
      {AUTH_ARTWORK_IMAGES.map((image, i) => (
        <img
          key={image}
          src={AUTH_IMAGE_SRC[image]}
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full object-cover transition-opacity ease-in-out"
          style={{ opacity: i === index ? 1 : 0, transitionDuration: `${AUTH_SLIDE_FADE_MS}ms` }}
        />
      ))}
      <div className="absolute inset-0" style={{ background: SHADE }} />
    </div>
  );
}
