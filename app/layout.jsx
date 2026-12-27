import '@fontsource/space-grotesk/latin-500.css'
import '@fontsource/space-grotesk/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import '@fontsource/caveat/latin-600.css'
import './style.css'
import benchmark from '../benchmark.json'
import Nav from './nav'

export const metadata = {
  title: { default: 'One Level — A 3D game development test', template: '%s · One Level' },
  description:
    'One private prompt. A fresh workspace. See the game each coding agent makes and how it got there.',
}

export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>
        <div className="site">
          <header className="mast">
            <a className="brand" href="/" aria-label="One Level home">
              <i />
              One Level
            </a>
            <Nav />
          </header>
          <main>{children}</main>
          <footer>
            <a className="brand" href="/">
              <i />
              One Level
            </a>
            <a className="version" href="/how-it-works/#versions">
              Lab v{benchmark.labVersion}
            </a>
            <a href="https://github.com/puri-adityakumar/one-level-web">Site source ↗</a>
          </footer>
        </div>
      </body>
    </html>
  )
}
