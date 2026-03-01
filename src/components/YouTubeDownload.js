import { useEffect, useState } from 'react';

export default function YouTubeDownload({ onDataLoaded }) {
  const [channelUrl, setChannelUrl] = useState('https://www.youtube.com/@veritasium');
  const [maxVideos, setMaxVideos] = useState(10);
  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [total, setTotal] = useState(0);
  const [latest, setLatest] = useState('');
  const [error, setError] = useState('');
  const [jobId, setJobId] = useState(null);
  const [hasKey, setHasKey] = useState(true);

  useEffect(() => {
    fetch('/api/youtube/status')
      .then((r) => r.json())
      .then((data) => setHasKey(!!data.hasKey))
      .catch(() => setHasKey(false));
  }, []);

  useEffect(() => {
    if (!jobId) return;
    const interval = setInterval(async () => {
      const res = await fetch(`/api/youtube/download/${jobId}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Download failed');
        setDownloading(false);
        setJobId(null);
        return;
      }
      setProgress(data.progress || 0);
      setTotal(data.total || 0);
      setLatest(data.latest || '');
      if (data.status === 'done') {
        setDownloading(false);
        setJobId(null);
        if (data.data) {
          onDataLoaded(data.data);
          const blob = new Blob([JSON.stringify(data.data, null, 2)], {
            type: 'application/json',
          });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = data.fileName || 'channel_data.json';
          a.click();
          URL.revokeObjectURL(url);
        }
      }
      if (data.status === 'error') {
        setError(data.error || 'Download failed');
        setDownloading(false);
        setJobId(null);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [jobId, onDataLoaded]);

  const handleDownload = async () => {
    setError('');
    setProgress(0);
    setTotal(0);
    setLatest('');
    setDownloading(true);
    try {
      const res = await fetch('/api/youtube/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ channel_url: channelUrl, max_videos: maxVideos }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Download failed');
      setJobId(data.jobId);
    } catch (err) {
      setError(err.message || 'Download failed');
      setDownloading(false);
    }
  };

  const handleLoadSample = async () => {
    setError('');
    try {
      const res = await fetch('/veritasium_channel_data_10.json');
      const data = await res.json();
      onDataLoaded(data);
    } catch (err) {
      setError('Failed to load sample JSON');
    }
  };

  const percent = total ? Math.round((progress / total) * 100) : 0;

  return (
    <div className="yt-download">
      <h2>YouTube Channel Download</h2>
      <p className="yt-help">
        Download metadata, transcripts, and stats for up to 100 videos and save it as JSON.
      </p>

      {!hasKey && (
        <div className="yt-warning">
          YOUTUBE_API_KEY is missing. You can still load the sample JSON for grading.
        </div>
      )}

      <div className="yt-form">
        <label>
          Channel URL
          <input
            type="text"
            value={channelUrl}
            onChange={(e) => setChannelUrl(e.target.value)}
            placeholder="https://www.youtube.com/@veritasium"
          />
        </label>
        <label>
          Max videos (1-100)
          <input
            type="number"
            min="1"
            max="100"
            value={maxVideos}
            onChange={(e) => setMaxVideos(Number(e.target.value))}
          />
        </label>
        <div className="yt-actions">
          <button onClick={handleDownload} disabled={downloading || !hasKey}>
            {downloading ? 'Downloading...' : 'Download Channel Data'}
          </button>
          <button type="button" className="secondary" onClick={handleLoadSample}>
            Load sample JSON
          </button>
        </div>
      </div>

      {downloading && (
        <div className="yt-progress">
          <div className="yt-progress-bar">
            <div className="yt-progress-fill" style={{ width: `${percent}%` }} />
          </div>
          <div className="yt-progress-meta">
            {progress}/{total} videos · {percent}% {latest ? `· ${latest}` : ''}
          </div>
        </div>
      )}

      {error && <div className="yt-error">{error}</div>}
    </div>
  );
}
