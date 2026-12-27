'use client'
import { useState } from 'react'

export default function Gallery({ media, title }) {
  const [index, setIndex] = useState(0)
  if (!media.length) return null
  const current = media[index]
  const move = (step) => setIndex((index + step + media.length) % media.length)
  return (
    <section className="gallery" aria-label={title + ' media'} aria-roledescription="carousel">
      <div className="stage">
        {current.kind === 'video' ? (
          <video
            key={current.src}
            src={current.src}
            poster={current.poster}
            aria-label={current.alt}
            preload="none"
            controls
            playsInline
          />
        ) : (
          <img src={current.src} alt={current.alt} />
        )}
      </div>
      {media.length > 1 && (
        <div className="controls">
          <button aria-label="Previous capture" onClick={() => move(-1)}>
            ←
          </button>
          <div className="thumbnails">
            {media.map((entry, i) => (
              <button
                key={i}
                aria-label={'Show ' + entry.kind + ' ' + (i + 1)}
                aria-pressed={i === index}
                onClick={() => setIndex(i)}
              >
                <img src={entry.poster || entry.src} alt="" loading="lazy" />
                {entry.kind === 'video' && <span aria-hidden="true">▶</span>}
              </button>
            ))}
          </div>
          <small aria-live="polite">
            {index + 1} / {media.length}
          </small>
          <button aria-label="Next capture" onClick={() => move(1)}>
            →
          </button>
        </div>
      )}
    </section>
  )
}
