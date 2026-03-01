import { useRef } from 'react';
import { toPng } from 'html-to-image';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  return (
    <div className="metric-tooltip">
      <p className="metric-tooltip-title">{label}</p>
      <p className="metric-tooltip-value">{payload[0].value?.toLocaleString()}</p>
      {point?.title && <p className="metric-tooltip-sub">{point.title}</p>}
    </div>
  );
}

export default function MetricTimeChart({ data, metric, onEnlarge }) {
  const chartRef = useRef(null);

  const handleDownload = async () => {
    if (!chartRef.current) return;
    const dataUrl = await toPng(chartRef.current, {
      cacheBust: true,
      backgroundColor: '#0b0b18',
    });
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${metric || 'metric'}_vs_time.png`;
    a.click();
  };

  return (
    <div className="metric-chart-wrap">
      <div className="metric-chart-header">
        <span>{metric} vs time</span>
        <div className="metric-chart-actions">
          <button type="button" onClick={handleDownload}>
            Download
          </button>
          {onEnlarge && (
            <button type="button" className="secondary" onClick={onEnlarge}>
              Enlarge
            </button>
          )}
        </div>
      </div>
      <div className="metric-chart-body" ref={chartRef} onClick={onEnlarge}>
        <ResponsiveContainer width="100%" height={280}>
          <LineChart data={data} margin={{ top: 8, right: 16, left: 0, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
            <XAxis
              dataKey="date"
              tick={{ fill: 'rgba(255,255,255,0.6)', fontSize: 11 }}
              axisLine={{ stroke: 'rgba(255,255,255,0.2)' }}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: 'rgba(255,255,255,0.6)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={<CustomTooltip />} />
            <Line type="monotone" dataKey="value" stroke="#a78bfa" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
