export function Wallpaper() {
  return (
    <div className="wallpaper" aria-hidden>
      <i className="blob b1" />
      <i className="blob b2" />
      <i className="blob b3" />
      <div className="fake-win fw1">
        <div className="fw-bar"><b /><b /><b /></div>
        {Array.from({ length: 9 }).map((_, i) => (
          <span key={i} style={{ width: `${40 + ((i * 37) % 50)}%` }} />
        ))}
      </div>
      <div className="fake-win fw2">
        <div className="fw-bar"><b /><b /><b /></div>
        <div className="fw-chart">
          {[40, 66, 52, 88, 70, 95, 60].map((h, i) => (
            <u key={i} style={{ height: `${h}%` }} />
          ))}
        </div>
      </div>
      <div className="fake-dock">
        {Array.from({ length: 7 }).map((_, i) => (
          <b key={i} />
        ))}
      </div>
    </div>
  );
}
