import type { ChatDTO, ChatStatsDTO, StatsDay } from '@timba/shared';
import { Eye, Heart, MessageSquare, Repeat2 } from 'lucide-react';
import { type PointerEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { get } from '../lib/api';
import { fullName, messagePreview } from '../lib/format';
import { toastError } from '../store';
import { t } from '../strings';
import { Avatar, Modal, Spinner } from './ui';
import { UserName } from './UserName';

const H = 170;
const PAD = { l: 34, r: 8, t: 10, b: 22 };

const fmt = (n: number) => n.toLocaleString(t.locale);
const signed = (n: number) => (n > 0 ? `+${fmt(n)}` : fmt(n));
const dayShort = (ts: number) => new Date(ts).toLocaleDateString(t.locale, { day: 'numeric', month: 'short' });

/** Round axis maximum and 3 ticks: 0, half, max. */
function niceMax(v: number) {
  if (v <= 4) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = [1, 2, 2.5, 5, 10].find((k) => k * p >= v)!;
  return m * p;
}

interface Series {
  label: string;
  /** CSS color of the marks */
  color: string;
  values: number[];
}

/**
 * One chart of the 30 days: a line (area) or bars; bars with a second series go below the axis
 * (joins up, leaves down). A hover or a tap shows the day's numbers.
 */
function DayChart({ days, series, kind }: { days: StatsDay[]; series: Series[]; kind: 'line' | 'bars' }) {
  const [hover, setHover] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const box = useRef<HTMLDivElement>(null);
  // drawn in real pixels, so the labels keep their size on a phone
  const [W, setW] = useState(560);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(240, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const n = days.length;
  const iw = W - PAD.l - PAD.r;
  const ih = H - PAD.t - PAD.b;
  const up = series[0]!;
  const down = series[1];
  const x = (i: number) => PAD.l + (kind === 'line' ? (i / Math.max(1, n - 1)) * iw : ((i + 0.5) / n) * iw);

  let yMin = 0;
  let yMax = niceMax(Math.max(...up.values, 0));
  if (kind === 'line') {
    const lo = Math.min(...up.values);
    const hi = Math.max(...up.values);
    // subscribers: zoom into the range, so a +3 on 1000 is still visible
    const span = Math.max(4, hi - lo);
    yMin = Math.max(0, Math.floor(lo - span * 0.15));
    yMax = Math.ceil(hi + span * 0.15);
  }
  const downMax = down ? niceMax(Math.max(...down.values, 0)) : 0;
  // with a second series the zero line splits the height by the two maxima
  const zeroY = down ? PAD.t + (ih * yMax) / (yMax + downMax) : PAD.t + ih;
  const upH = zeroY - PAD.t;
  const y = (v: number) => zeroY - ((v - yMin) / (yMax - yMin || 1)) * upH;
  const yDown = (v: number) => zeroY + (downMax ? (v / downMax) * (PAD.t + ih - zeroY) : 0);

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = ref.current!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = kind === 'line' ? Math.round(((px - PAD.l) / iw) * (n - 1)) : Math.floor(((px - PAD.l) / iw) * n);
    setHover(Math.max(0, Math.min(n - 1, i)));
  };

  const bw = Math.max(2, iw / n - 3);
  const line = up.values.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  const ticks = kind === 'line' ? [yMin, Math.round((yMin + yMax) / 2), yMax] : [0, yMax / 2, yMax];

  return (
    <div className="stats-chart">
      {series.length > 1 && (
        <div className="stats-legend">
          {series.map((s) => (
            <span key={s.label}>
              <i style={{ background: s.color }} /> {s.label}
            </span>
          ))}
        </div>
      )}
      <div className="stats-plot" ref={box}>
        <svg
          ref={ref}
          viewBox={`0 0 ${W} ${H}`}
          width={W}
          height={H}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
          role="img"
        >
          {ticks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} className="stats-grid" />
              <text x={PAD.l - 6} y={y(v) + 4} className="stats-axis" textAnchor="end">
                {fmt(Math.round(v))}
              </text>
            </g>
          ))}
          {down && <line x1={PAD.l} x2={W - PAD.r} y1={zeroY} y2={zeroY} className="stats-zero" />}
          {[0, Math.floor((n - 1) / 2), n - 1].map((i) => (
            <text key={i} x={x(i)} y={H - 5} className="stats-axis" textAnchor={i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle'}>
              {dayShort(days[i]!.day)}
            </text>
          ))}
          {kind === 'line' ? (
            <>
              <path d={`${line}L${x(n - 1)},${zeroY}L${x(0)},${zeroY}Z`} fill={up.color} opacity={0.12} />
              <path d={line} fill="none" stroke={up.color} strokeWidth={2} strokeLinejoin="round" />
              {hover !== null && (
                <>
                  <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={zeroY} className="stats-cross" />
                  <circle cx={x(hover)} cy={y(up.values[hover]!)} r={4.5} fill={up.color} className="stats-dot" />
                </>
              )}
            </>
          ) : (
            days.map((_, i) => {
              const v = up.values[i]!;
              const d = down?.values[i] ?? 0;
              const dim = hover !== null && hover !== i ? 0.45 : 1;
              return (
                <g key={i} opacity={dim}>
                  {v > 0 && (
                    <rect x={x(i) - bw / 2} y={y(v)} width={bw} height={Math.max(1, zeroY - y(v) - (down ? 1 : 0))} rx={Math.min(3, bw / 2)} fill={up.color} />
                  )}
                  {d > 0 && (
                    <rect x={x(i) - bw / 2} y={zeroY + 1} width={bw} height={Math.max(1, yDown(d) - zeroY - 1)} rx={Math.min(3, bw / 2)} fill={down!.color} />
                  )}
                </g>
              );
            })
          )}
        </svg>
        {hover !== null && (
          <div className="stats-tip" style={{ left: `${(x(hover) / W) * 100}%` }}>
            <b>{dayShort(days[hover]!.day)}</b>
            {series.map((s) => (
              <span key={s.label}>
                {series.length > 1 && <i style={{ background: s.color }} />}
                {s.label}: {fmt(s.values[hover]!)}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Tile({ value, label, delta }: { value: string; label: string; delta?: { text: string; good: boolean | null } }) {
  return (
    <div className="stats-tile">
      <div className="stats-tile-value">{value}</div>
      <div className="stats-tile-label">{label}</div>
      {delta && <div className={`stats-tile-delta${delta.good === null ? '' : delta.good ? ' good' : ' bad'}`}>{delta.text}</div>}
    </div>
  );
}

/** Statistics of a group or channel, for its admins. */
export function StatsModal({ chat, onClose }: { chat: ChatDTO; onClose: () => void }) {
  const [st, setSt] = useState<ChatStatsDTO | null>(null);
  useEffect(() => {
    get<ChatStatsDTO>(`/api/chats/${chat.id}/stats?tz=${new Date().getTimezoneOffset()}`).then(setSt).catch((e) => {
      toastError(e);
      onClose();
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.id]);

  const channel = chat.type === 'channel';
  const accent = 'var(--accent)';
  const muted = 'var(--stats-muted)';

  return (
    <Modal title={`${t.stats.title}: ${chat.title}`} onClose={onClose} wide className="stats-modal">
      {!st && <Spinner />}
      {st && (
        <>
          <div className="stats-tiles">
            <Tile
              value={fmt(st.members)}
              label={channel ? t.stats.subscribers : t.stats.members}
              delta={{ text: `${signed(st.growth7)} ${t.stats.week}`, good: st.growth7 === 0 ? null : st.growth7 > 0 }}
            />
            <Tile value={`+${fmt(st.joins30)} / −${fmt(st.leaves30)}`} label={`${t.stats.joins} / ${t.stats.leaves} ${t.stats.days30}`} />
            {channel ? (
              <>
                <Tile value={fmt(st.avgViews)} label={t.stats.avgViews} />
                <Tile value={fmt(st.avgShares)} label={t.stats.avgShares} />
                <Tile value={fmt(st.avgReactions)} label={t.stats.avgReactions} />
              </>
            ) : (
              <Tile value={fmt(st.messages30)} label={`${t.stats.messages30} ${t.stats.days30}`} />
            )}
          </div>

          <h4 className="stats-h">{t.stats.growthChart}</h4>
          <DayChart kind="line" days={st.days} series={[{ label: channel ? t.stats.subscribers : t.stats.members, color: accent, values: st.days.map((d) => d.members) }]} />

          <h4 className="stats-h">{t.stats.joinsChart}</h4>
          <DayChart
            kind="bars"
            days={st.days}
            series={[
              { label: t.stats.joins, color: accent, values: st.days.map((d) => d.joins) },
              { label: t.stats.leaves, color: muted, values: st.days.map((d) => d.leaves) },
            ]}
          />

          <h4 className="stats-h">{channel ? t.stats.postsChart : t.stats.messagesChart}</h4>
          <DayChart
            kind="bars"
            days={st.days}
            series={[{ label: channel ? t.stats.posts30 : t.stats.messages30, color: accent, values: st.days.map((d) => d.messages) }]}
          />

          {channel ? (
            <>
              <h4 className="stats-h">{t.stats.recentPosts}</h4>
              {!st.posts.length && <div className="list-hint">{t.stats.noPosts}</div>}
              <div className="stats-posts">
                {st.posts.map((p) => {
                  const max = Math.max(...st.posts.map((x) => x.views), 1);
                  return (
                    <div key={p.message.id} className="stats-post">
                      <div className="stats-post-text">{messagePreview(p.message) || t.stats.empty}</div>
                      <div className="stats-post-bar">
                        <i style={{ width: `${(p.views / max) * 100}%` }} />
                      </div>
                      <div className="stats-post-nums">
                        <span title={t.stats.views}>
                          <Eye size={14} /> {fmt(p.views)}
                        </span>
                        <span title={t.stats.shares}>
                          <Repeat2 size={14} /> {fmt(p.shares)}
                        </span>
                        <span title={t.stats.reactions}>
                          <Heart size={14} /> {fmt(p.reactions)}
                        </span>
                        {chat.commentsEnabled && (
                          <span title={t.stats.comments}>
                            <MessageSquare size={14} /> {fmt(p.comments)}
                          </span>
                        )}
                        <small>{new Date(p.message.createdAt).toLocaleDateString(t.locale, { day: 'numeric', month: 'short' })}</small>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <h4 className="stats-h">{t.stats.topMembers}</h4>
              {!st.topMembers.length && <div className="list-hint">{t.stats.noMessages}</div>}
              {st.topMembers.map((m) => (
                <div key={m.user.id} className="chat-item compact">
                  <Avatar id={m.user.id} name={fullName(m.user)} fileId={m.user.avatarFileId} size={38} />
                  <div className="chat-item-body">
                    <span className="chat-item-title"><UserName user={m.user} /></span>
                    <span className="chat-item-preview">{t.stats.messagesCount(m.messages)}</span>
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      )}
    </Modal>
  );
}
