import '@fontsource/space-grotesk/latin-500.css'
import '@fontsource/space-grotesk/latin-700.css'
import '@fontsource/ibm-plex-mono/latin-500.css'
import './style.css'

export const metadata = {
  title: 'One Level — A 3D game development test',
  description:
    'One private prompt. A fresh workspace. See the game each coding agent makes and how it got there.',
}
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
