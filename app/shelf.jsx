import { gamePath } from './format.mjs'
import builds from '../pages/builds.json'

export default function Shelf({ games }) {
  return (
    <div className="game-shelf">
      {games.map((game) => {
        const cover = game.media[0]
        const build = builds[game.id]
        return (
          <article key={game.id}>
            {cover && (
              <a href={gamePath(game)} className="game-art" aria-label={game.title + ' details'}>
                <img src={cover.poster || cover.src} alt={cover.alt} width="1280" height="720" loading="lazy" />
              </a>
            )}
            <div className="game-info">
              <small>{game.model}</small>
              <h2><a href={gamePath(game)}>{game.title}</a></h2>
              {build && <p>{build.summary}</p>}
              <div className="links">
                {game.play && <a className="play" href={game.play} aria-label={'Play ' + game.title}>Play ↗</a>}
                <a href={gamePath(game)}>View test →</a>
              </div>
            </div>
          </article>
        )
      })}
    </div>
  )
}
