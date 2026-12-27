// Keep labels in the document so the diagram reflows and reads in order on a phone.
function Sketch({ kind }) {
  const art = {
    brief: (
      <>
        <path d="M21 8 68 4l11 13 3 55-58 3Z" fill="#ffda68" />
        <path d="M68 5l-2 14 13-2M34 29l33-2m-33 11 25-1m-24 10 33-2M36 56l15-1" />
        <path d="M43 13 42 6q0-9 8-4c3 3 3 18-2 18q-4 0-3-8" />
      </>
    ),
    build: (
      <>
        <path d="M50 4 86 23 84 60 49 78 15 60 14 23Z" fill="#b8dce8" />
        <path d="M15 23 49 40 86 23 50 4Z" fill="#ddf1f3" />
        <path d="M49 40v38l35-18 2-37Z" fill="#80b9cf" />
        <path d="M32 14l35 17-1 38M32 69l-1-37 36-19M15 41l34 18 36-18" />
      </>
    ),
    play: (
      <>
        <path
          d="M25 20q10-6 24 0 21-6 28 2c9 11 19 45 9 47-9 4-16-18-25-18l-22 1C29 52 25 72 15 67 4 63 16 26 25 20Z"
          fill="#ffa38a"
        />
        <path d="M24 36h16m-8-8v16m29-5 1 1m9-9 1 1" strokeWidth="5" />
      </>
    ),
    code: (
      <>
        <path d="M9 13 91 10 89 68 11 71Z" fill="#b7dac1" />
        <path d="M10 26l80-3m-70-4h1m6 0h1m6 0h1m2 19-11 10 11 8m25-19 12 9-11 10m-9-23-9 27" />
      </>
    ),
    result: (
      <>
        <path d="M17 7 82 9 80 75 16 73Z" fill="#fffefa" />
        <path d="M26 60V48h10v12m9 0V38h10v22m9 0V28h9v32" fill="#f6c84c" />
        <path d="M23 61h53M28 20l5 5 9-11M50 20l18 1" />
      </>
    ),
  }
  return (
    <svg
      className="sketch"
      viewBox="0 -2 100 84"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {art[kind]}
    </svg>
  )
}

function Arrow() {
  return (
    <svg
      className="arrow"
      viewBox="0 0 80 34"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 21Q36 9 75 17M62 5l13 12-15 10" />
    </svg>
  )
}

export default function Workflow() {
  return (
    <figure className="workflow" aria-label="From brief to published result">
      <div>
        <Sketch kind="brief" />
        Same brief
      </div>
      <Arrow />
      <div>
        <Sketch kind="build" />
        AI builds
      </div>
      <Arrow />
      <div className="fork">
        <div>
          <Sketch kind="play" />
          Human plays
        </div>
        <div>
          <Sketch kind="code" />
          AI reviews code
        </div>
      </div>
      <Arrow />
      <div>
        <Sketch kind="result" />
        Results
      </div>
    </figure>
  )
}
