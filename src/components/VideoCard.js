export default function VideoCard({ title, thumbnailUrl, videoUrl }) {
  const handleOpen = () => {
    if (videoUrl) window.open(videoUrl, '_blank', 'noreferrer');
  };

  return (
    <div
      className="video-card"
      onClick={handleOpen}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter') handleOpen();
      }}
    >
      {thumbnailUrl ? (
        <img src={thumbnailUrl} alt={title} className="video-card-thumb" />
      ) : (
        <div className="video-card-thumb placeholder">No thumbnail</div>
      )}
      <div className="video-card-body">
        <div className="video-card-title">{title}</div>
        <div className="video-card-action">Open on YouTube →</div>
      </div>
    </div>
  );
}
