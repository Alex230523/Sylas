/**
 * Une trace GPX FICTIVE pour les tests : une ligne droite vers le nord depuis un point donné, un point toutes
 * les 30 secondes, environ 100 m entre deux points (≈ 5:00 /km).
 */
export function gpxTrack(
  start: Date,
  points: number,
  options: { time?: boolean; lat?: number; lon?: number; /** Fréquence cardiaque à chaque point (extension Garmin). */ hr?: number } = {},
): string {
  const { time = true, lat = 50.8, lon = 4.35, hr } = options;
  const heart = hr ? `<extensions><gpxtpx:TrackPointExtension><gpxtpx:hr>${hr}</gpxtpx:hr></gpxtpx:TrackPointExtension></extensions>` : "";
  const rows = Array.from({ length: points }, (_, i) => {
    const at = new Date(start.getTime() + i * 30_000).toISOString();
    return `<trkpt lat="${(lat + i * 0.0009).toFixed(6)}" lon="${lon.toFixed(6)}"><ele>${50 + (i % 5)}</ele>${time ? `<time>${at}</time>` : ""}${heart}</trkpt>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="test"><trk><name>Sortie fictive</name><trkseg>${rows.join("")}</trkseg></trk></gpx>`;
}
